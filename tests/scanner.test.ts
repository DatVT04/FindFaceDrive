import { describe, it, expect, vi } from 'vitest'
import { scanFolder, type ScanDeps, type ScanProgress } from '../src/core/scanner'
import { ENGINE_VERSION, type DriveFile, type PhotoRecord } from '../src/shared/types'
import type { FoundImage } from '../src/core/drive-client'

function file(id: string): DriveFile {
  return {
    id,
    name: `${id}.jpg`,
    mimeType: 'image/jpeg',
    modifiedTime: '2026-01-01T00:00:00Z',
  }
}

/** Ảnh nằm ngay tại thư mục gốc của lần quét. */
function found(id: string, ancestors = ['F1'], path = ''): FoundImage {
  const segments = path ? path.split('/') : []
  // Đứng ở ancestors[i] thì chỉ còn thấy i đoạn cuối của đường dẫn.
  const paths = Object.fromEntries(
    ancestors.map((a, i) => [a, segments.slice(segments.length - i).join('/')]),
  )
  return { file: file(id), ancestors, path, paths }
}

/** Record đã có trong cache, để thử nhánh bỏ qua. */
function cached(
  fileId: string,
  folderIds = ['F1'],
  folderPaths: Record<string, string> = { [folderIds[0]!]: '' },
): PhotoRecord {
  return {
    fileId,
    folderId: folderIds[0]!,
    folderIds,
    folderPath: '',
    folderPaths,
    name: `${fileId}.jpg`,
    modifiedTime: '2026-01-01T00:00:00Z',
    faces: [],
    engineVersion: ENGINE_VERSION,
    scannedAt: 1,
  }
}

function deps(over: Partial<ScanDeps> = {}): ScanDeps {
  return {
    listImages: async function* () {
      yield found('a')
      yield found('b')
    },
    fetchBitmap: vi.fn().mockResolvedValue({} as ImageBitmap),
    detectFaces: vi.fn().mockResolvedValue([
      {
        box: [0, 0, 1, 1],
        landmarks: [],
        detScore: 0.9,
        embedding: new Float32Array([1, 0]),
      },
    ]),
    getRecord: async () => undefined,
    save: vi.fn(async () => {}),
    ...over,
  }
}

describe('scanFolder', () => {
  it('lưu một record cho mỗi ảnh chưa quét', async () => {
    const d = deps()
    await scanFolder('F1', d, () => {})
    expect(d.save).toHaveBeenCalledTimes(2)
  })

  it('gắn folderId và engineVersion vào record đã lưu', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      save: async (r) => {
        saved.push(r)
      },
    })
    await scanFolder('F1', d, () => {})
    expect(saved[0]!.folderId).toBe('F1')
    expect(saved[0]!.engineVersion).toBe(ENGINE_VERSION)
  })

  it('bỏ qua ảnh đã có trong cache', async () => {
    const d = deps({ getRecord: async (id) => (id === 'a' ? cached('a') : undefined) })
    await scanFolder('F1', d, () => {})
    expect(d.fetchBitmap).toHaveBeenCalledTimes(1)
    expect(d.save).toHaveBeenCalledTimes(1)
  })

  it('lưu record với mảng faces rỗng khi ảnh không có mặt nào', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      detectFaces: async () => [],
      save: async (r) => {
        saved.push(r)
      },
    })
    await scanFolder('F1', d, () => {})
    expect(saved).toHaveLength(2)
    expect(saved[0]!.faces).toEqual([])
  })

  it('một ảnh lỗi không làm dừng các ảnh còn lại', async () => {
    const d = deps({
      fetchBitmap: vi.fn(async (f: DriveFile) => {
        if (f.id === 'a') throw new Error('tải hỏng')
        return {} as ImageBitmap
      }),
    })
    const progress: ScanProgress[] = []
    await scanFolder('F1', d, (p) => progress.push(p))
    expect(d.save).toHaveBeenCalledTimes(1)
    expect(progress.at(-1)!.failed).toBe(1)
  })

  it('báo tiến độ tăng dần và có tổng số', async () => {
    const progress: ScanProgress[] = []
    await scanFolder('F1', deps(), (p) => progress.push(p))
    const last = progress.at(-1)!
    expect(last.total).toBe(2)
    expect(last.done).toBe(2)
  })

  it('đếm số ảnh bỏ qua vào trường skipped', async () => {
    const progress: ScanProgress[] = []
    const d = deps({ getRecord: async (id) => (id === 'a' ? cached('a') : undefined) })
    await scanFolder('F1', d, (p) => progress.push(p))
    expect(progress.at(-1)!.skipped).toBe(1)
    expect(progress.at(-1)!.total).toBe(1)
  })

  it('không lưu landmarks vào record (chỉ cần lúc căn chỉnh)', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      save: async (r) => {
        saved.push(r)
      },
    })
    await scanFolder('F1', d, () => {})
    expect(saved[0]!.faces[0]).not.toHaveProperty('landmarks')
  })

  it('dừng khi signal bị abort', async () => {
    const ac = new AbortController()
    const d = deps({
      listImages: async function* () {
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) yield found(id)
      },
      fetchBitmap: vi.fn(async () => {
        ac.abort()
        return {} as ImageBitmap
      }),
    })
    await scanFolder('F1', d, () => {}, ac.signal)
    expect((d.save as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThan(6)
  })
})

describe('scanFolder báo lý do lỗi', () => {
  it('giữ lại thông báo của lần hỏng đầu tiên', async () => {
    const progress: ScanProgress[] = []
    const d = deps({
      fetchBitmap: vi.fn(async () => {
        throw new Error('lh3.googleusercontent.com: quá 30s không phản hồi')
      }),
    })
    await scanFolder('F1', d, (p) => progress.push(p))
    expect(progress.at(-1)!.firstError).toBe(
      'lh3.googleusercontent.com: quá 30s không phản hồi',
    )
  })

  it('không ghi đè lý do khi các ảnh sau cũng hỏng', async () => {
    const progress: ScanProgress[] = []
    let n = 0
    const d = deps({
      fetchBitmap: vi.fn(async () => {
        throw new Error(`hỏng lần ${++n}`)
      }),
    })
    await scanFolder('F1', d, (p) => progress.push(p))
    expect(progress.at(-1)!.firstError).toBe('hỏng lần 1')
  })

  it('không đặt firstError khi mọi ảnh đều xong', async () => {
    const progress: ScanProgress[] = []
    await scanFolder('F1', deps(), (p) => progress.push(p))
    expect(progress.at(-1)!.firstError).toBeUndefined()
  })
})

describe('scanFolder quét cả thư mục con', () => {
  it('lưu chuỗi thư mục cha vào folderIds', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      listImages: async function* () {
        yield found('a', ['DAY1', 'GOC'], 'DAY 1')
      },
      save: async (r) => {
        saved.push(r)
      },
    })
    await scanFolder('GOC', d, () => {})
    expect(saved[0]!.folderId).toBe('DAY1')
    expect(saved[0]!.folderIds).toEqual(['DAY1', 'GOC'])
    expect(saved[0]!.folderPath).toBe('DAY 1')
  })

  it('ảnh đã quét từ thư mục con được gắn thêm thư mục cha, không tải lại', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      listImages: async function* () {
        yield found('a', ['DAY1', 'GOC'], 'DAY 1')
      },
      // Lần trước người dùng đứng ngay trong DAY1 mà quét.
      getRecord: async (id) => (id === 'a' ? cached('a', ['DAY1']) : undefined),
      save: async (r) => {
        saved.push(r)
      },
    })
    await scanFolder('GOC', d, () => {})

    expect(d.fetchBitmap).not.toHaveBeenCalled()
    expect(saved).toHaveLength(1)
    expect(saved[0]!.folderIds).toEqual(['DAY1', 'GOC'])
  })

  it('không ghi lại gì khi thư mục cha đã có sẵn trong folderIds', async () => {
    const d = deps({
      listImages: async function* () {
        yield found('a', ['DAY1', 'GOC'], 'DAY 1')
      },
      getRecord: async () => cached('a', ['DAY1', 'GOC'], { DAY1: '', GOC: 'DAY 1' }),
    })
    await scanFolder('GOC', d, () => {})
    expect(d.save).not.toHaveBeenCalled()
  })

  it('đếm số thư mục đã duyệt qua', async () => {
    const progress: ScanProgress[] = []
    const d = deps({
      listImages: async function* () {
        yield found('a', ['GOC'], '')
        yield found('b', ['DAY1', 'GOC'], 'DAY 1')
        yield found('c', ['DAY2', 'GOC'], 'DAY 2')
      },
    })
    await scanFolder('GOC', d, (p) => progress.push(p))
    expect(progress.at(-1)!.folders).toBe(3)
  })

  it('báo listing=true khi còn đang liệt kê và false khi đã xong', async () => {
    const progress: ScanProgress[] = []
    await scanFolder('F1', deps(), (p) => progress.push(p))
    expect(progress.some((p) => p.listing)).toBe(true)
    expect(progress.at(-1)!.listing).toBe(false)
  })
})
