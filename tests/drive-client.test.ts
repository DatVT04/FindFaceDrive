import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  listImages,
  listImagesDeep,
  fetchImageBlob,
  extractDriveErrorMessage,
} from '../src/core/drive-client'
import type { DriveFile } from '../src/shared/types'

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

describe('listImages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('đi hết các trang và trả về mọi file', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          nextPageToken: 'T2',
          files: [
            { id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          files: [
            { id: 'b', name: 'b.jpg', mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z' },
          ],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const out: DriveFile[] = []
    for await (const f of listImages('FOLDER1', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.id)).toEqual(['a', 'b'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gắn token vào header Authorization', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ files: [] }))
    vi.stubGlobal('fetch', fetchMock)

    for await (const _ of listImages('FOLDER1', 'TOKEN')) {
      /* rỗng */
    }

    const init = fetchMock.mock.calls[0]![1]
    expect(init.headers.Authorization).toBe('Bearer TOKEN')
  })

  it('truyền pageToken của trang trước sang request tiếp theo', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ nextPageToken: 'T2', files: [] }))
      .mockResolvedValueOnce(jsonResponse({ files: [] }))
    vi.stubGlobal('fetch', fetchMock)

    for await (const _ of listImages('FOLDER1', 'TOKEN')) {
      /* rỗng */
    }

    expect(fetchMock.mock.calls[1]![0]).toContain('pageToken=T2')
  })

  it('lọc bỏ file HEIC và RAW', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          files: [
            { id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '' },
            { id: 'b', name: 'b.heic', mimeType: 'image/heic', modifiedTime: '' },
            { id: 'c', name: 'c.cr2', mimeType: 'image/x-canon-cr2', modifiedTime: '' },
            { id: 'd', name: 'd.png', mimeType: 'image/png', modifiedTime: '' },
          ],
        }),
      ),
    )

    const out: DriveFile[] = []
    for await (const f of listImages('FOLDER1', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.id)).toEqual(['a', 'd'])
  })

  it('ném lỗi có mã trạng thái khi Drive trả về lỗi', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: async () => 'bị chặn',
      } as unknown as Response),
    )

    const iter = listImages('FOLDER1', 'TOKEN')
    await expect(iter.next()).rejects.toThrow('403')
  })
})

describe('fetchImageBlob', () => {
  it('dùng thumbnailLink đã đổi cỡ trước tiên', async () => {
    const blob = new Blob(['x'])
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, blob: async () => blob } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    const file: DriveFile = {
      id: 'a',
      name: 'a.jpg',
      mimeType: 'image/jpeg',
      modifiedTime: '',
      thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220',
    }
    await fetchImageBlob(file, 'TOKEN', 1024)

    expect(fetchMock.mock.calls[0]![0]).toBe('https://lh3.googleusercontent.com/abc=s1024')
  })

  it('lùi sang URL dự phòng khi link đầu tiên hỏng', async () => {
    const blob = new Blob(['x'])
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 } as unknown as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, blob: async () => blob } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    const file: DriveFile = {
      id: 'a',
      name: 'a.jpg',
      mimeType: 'image/jpeg',
      modifiedTime: '',
      thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220',
    }
    const result = await fetchImageBlob(file, 'TOKEN', 1024)

    expect(result).toBe(blob)
    expect(fetchMock.mock.calls[1]![0]).toBe('https://drive.google.com/thumbnail?id=a&sz=w1024')
  })
})

describe('extractDriveErrorMessage', () => {
  it('bóc lấy câu thông báo từ lỗi JSON của Drive', () => {
    const body = JSON.stringify({
      error: {
        code: 403,
        message: 'Google Drive API has not been used in project 299039528219 before or it is disabled.',
        errors: [{ message: 'dài dòng', domain: 'usageLimits' }],
        status: 'PERMISSION_DENIED',
        details: [{ '@type': 'x', metadata: { service: 'drive.googleapis.com' } }],
      },
    })
    expect(extractDriveErrorMessage(body)).toBe(
      'Google Drive API has not been used in project 299039528219 before or it is disabled.',
    )
  })

  it('xử lý được dạng error là chuỗi', () => {
    expect(extractDriveErrorMessage('{"error":"invalid_token"}')).toBe('invalid_token')
  })

  it('giữ nguyên văn khi không phải JSON', () => {
    expect(extractDriveErrorMessage('Service Unavailable')).toBe('Service Unavailable')
  })

  it('không trả về chuỗi rỗng khi phản hồi rỗng', () => {
    expect(extractDriveErrorMessage('')).toBe('không rõ nguyên nhân')
  })

  it('giữ nguyên văn khi JSON không có trường error', () => {
    expect(extractDriveErrorMessage('{"foo":1}')).toBe('{"foo":1}')
  })
})

describe('listImagesDeep', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  /**
   * Giả lập Drive từ một cây mô tả sẵn. Phân biệt lời gọi lấy ảnh với lời gọi
   * lấy thư mục con bằng chính câu truy vấn, như Drive thật.
   */
  function fakeDrive(tree: Record<string, { images: string[]; folders: [string, string][] }>) {
    return vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get('q')!
      const parent = /'([^']+)' in parents/.exec(q)![1]!
      const node = tree[parent] ?? { images: [], folders: [] }

      if (q.includes('application/vnd.google-apps.folder')) {
        return jsonResponse({ files: node.folders.map(([id, name]) => ({ id, name })) })
      }
      return jsonResponse({
        files: node.images.map((id) => ({
          id,
          name: `${id}.jpg`,
          mimeType: 'image/jpeg',
          modifiedTime: '2026-01-01T00:00:00Z',
        })),
      })
    })
  }

  it('lấy ảnh ở cả thư mục gốc lẫn thư mục con', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({
        GOC: { images: ['g1'], folders: [['DAY1', 'DAY 1'], ['DAY2', 'DAY 2']] },
        DAY1: { images: ['a'], folders: [] },
        DAY2: { images: ['b'], folders: [] },
      }),
    )

    const out = []
    for await (const f of listImagesDeep('GOC', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.file.id)).toEqual(['g1', 'a', 'b'])
  })

  it('gắn đường dẫn và chuỗi thư mục cha cho ảnh ở tầng sâu', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({
        GOC: { images: [], folders: [['DAY1', 'DAY 1']] },
        DAY1: { images: [], folders: [['CI', 'Check In']] },
        CI: { images: ['x'], folders: [] },
      }),
    )

    const out = []
    for await (const f of listImagesDeep('GOC', 'TOKEN')) out.push(f)

    expect(out).toHaveLength(1)
    expect(out[0]!.path).toBe('DAY 1/Check In')
    expect(out[0]!.ancestors).toEqual(['CI', 'DAY1', 'GOC'])
  })

  it('ảnh ngay tại gốc có đường dẫn rỗng', async () => {
    vi.stubGlobal('fetch', fakeDrive({ GOC: { images: ['x'], folders: [] } }))

    const out = []
    for await (const f of listImagesDeep('GOC', 'TOKEN')) out.push(f)

    expect(out[0]!.path).toBe('')
    expect(out[0]!.ancestors).toEqual(['GOC'])
  })

  it('không đi vào cùng một thư mục hai lần', async () => {
    // Shortcut trỏ ngược lên trên: không chặn thì quét lặp vô tận.
    vi.stubGlobal(
      'fetch',
      fakeDrive({
        GOC: { images: [], folders: [['A', 'A']] },
        A: { images: ['x'], folders: [['GOC', 'quay lại gốc'], ['A', 'chính nó']] },
      }),
    )

    const out = []
    for await (const f of listImagesDeep('GOC', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.file.id)).toEqual(['x'])
  })

  it('báo tên thư mục đang duyệt qua onFolder', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({
        GOC: { images: [], folders: [['DAY1', 'DAY 1']] },
        DAY1: { images: ['x'], folders: [] },
      }),
    )

    const seen: string[] = []
    for await (const _ of listImagesDeep('GOC', 'TOKEN', (p) => seen.push(p))) {
      // chỉ cần chạy hết
    }

    expect(seen).toEqual(['', 'DAY 1'])
  })
})
