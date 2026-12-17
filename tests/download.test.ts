import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchOriginal } from '../src/core/drive-client'
import { downloadAsZip } from '../src/core/zip'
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
    await expect(downloadAsZip([match], 'T', 'x.zip', () => {})).rejects.toThrow(
      'Lý do: Drive API 404: File not found: a',
    )
  })
})
