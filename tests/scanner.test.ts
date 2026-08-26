import { describe, it, expect, vi } from 'vitest'
import { scanFolder, type ScanDeps, type ScanProgress } from '../src/core/scanner'
import { ENGINE_VERSION, type DriveFile, type PhotoRecord } from '../src/shared/types'

function file(id: string): DriveFile {
  return {
    id,
    name: `${id}.jpg`,
    mimeType: 'image/jpeg',
    modifiedTime: '2026-01-01T00:00:00Z',
  }
}

function deps(over: Partial<ScanDeps> = {}): ScanDeps {
  return {
    listImages: async function* () {
      yield file('a')
      yield file('b')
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
    alreadyScanned: async () => new Set<string>(),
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
    const d = deps({ alreadyScanned: async () => new Set(['a']) })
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
    const d = deps({ alreadyScanned: async () => new Set(['a']) })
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
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) yield file(id)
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
