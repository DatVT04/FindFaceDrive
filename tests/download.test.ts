import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchOriginal } from '../src/core/drive-client'
import { downloadAsZip, saveToFolder } from '../src/core/zip'
import type { Match } from '../src/shared/types'

function reply(status: number, body: unknown = {}) {
  return {
    ok: status === 200,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob(['ảnh']),
  } as unknown as Response
}

const match: Match = { fileId: 'a', name: 'a.jpg', folderPath: '', score: 0.6, box: [0, 0, 1, 1] }

afterEach(() => vi.unstubAllGlobals())

describe('fetchOriginal', () => {
  it('chủ thư mục tắt quyền tải thì nói đúng như vậy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('alt=media')
          ? reply(403, { error: { message: 'The user does not have sufficient permissions' } })
          : reply(200, { capabilities: { canDownload: false } }),
      ),
    )
    await expect(fetchOriginal('a', 'T', 1)).rejects.toThrow('tắt quyền tải xuống')
  })

  it('403 vì lý do khác thì giữ nguyên thông báo của Drive', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('alt=media')
          ? reply(403, { error: { message: 'File not shared with you' } })
          : reply(200, { capabilities: { canDownload: true } }),
      ),
    )
    await expect(fetchOriginal('a', 'T', 1)).rejects.toThrow('File not shared with you')
  })

  it('Drive quá tải thì thử lại', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(429, { error: { message: 'Rate Limit Exceeded' } }))
      .mockResolvedValueOnce(reply(200))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchOriginal('a', 'T', 1)).resolves.toBeInstanceOf(Blob)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('downloadAsZip', () => {
  it('không tải được tấm nào thì kèm lý do, không chỉ báo chung chung', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(404, { error: { message: 'File not found: a' } })))
    await expect(downloadAsZip([match], 'T', 'x', () => {})).rejects.toThrow(
      'Lý do: Drive API 404: File not found: a',
    )
  })
})

/** Thư mục giả trong bộ nhớ, đủ những gì saveToFolder dùng tới. */
function fakeFolder() {
  const files = new Map<string, string>()
  function dir(prefix: string): FileSystemDirectoryHandle {
    return {
      getDirectoryHandle: async (name: string) => dir(`${prefix}${name}/`),
      getFileHandle: async (name: string) => ({
        createWritable: async () => {
          const chunks: BlobPart[] = []
          return new WritableStream<Uint8Array>({
            write: (c) => void chunks.push(c as Uint8Array<ArrayBuffer>),
            close: async () => void files.set(`${prefix}${name}`, await new Blob(chunks).text()),
          })
        },
      }),
    } as unknown as FileSystemDirectoryHandle
  }
  return { root: dir(''), files }
}

describe('saveToFolder', () => {
  const m = (fileId: string, name: string, folderPath = ''): Match => ({ ...match, fileId, name, folderPath })

  it('lưu từng ảnh vào đúng thư mục con, tên trùng thì thêm số, ký tự cấm thì thay', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const id = /files\/([^?]+)/.exec(url)![1]!
      return { ok: true, status: 200, blob: async () => new Blob([`ảnh ${id}`]) } as unknown as Response
    }))
    const { root, files } = fakeFolder()
    const progress: number[] = []
    await saveToFolder(
      [m('a', 'IMG_1.jpg', 'DAY 1/Check In'), m('b', 'IMG_1.jpg', 'DAY 1/Check In'), m('c', 'giờ 10:30.jpg')],
      'T',
      root,
      'HANA - 3 ảnh',
      (done) => progress.push(done),
    )
    expect(Object.fromEntries(files)).toEqual({
      'HANA - 3 ảnh/DAY 1/Check In/IMG_1.jpg': 'ảnh a',
      'HANA - 3 ảnh/DAY 1/Check In/IMG_1 (2).jpg': 'ảnh b',
      'HANA - 3 ảnh/giờ 10-30.jpg': 'ảnh c',
    })
    expect(progress.sort()).toEqual([1, 2, 3])
  })

  it('vài tấm lỗi thì vẫn lưu những tấm còn lại và báo lý do', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/b?')
        ? reply(404, { error: { message: 'File not found: b' } })
        : ({ ok: true, status: 200, blob: async () => new Blob(['x']) } as unknown as Response),
    ))
    const { root, files } = fakeFolder()
    await expect(
      saveToFolder([m('a', 'a.jpg'), m('b', 'b.jpg')], 'T', root, 'X', () => {}),
    ).rejects.toThrow('Đã lưu 1 ảnh, 1 ảnh lỗi. Lý do: Drive API 404: File not found: b')
    expect([...files.keys()]).toEqual(['X/a.jpg'])
  })
})
