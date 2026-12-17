import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { listImagesDeep, type DriveAuth } from '../src/core/drive-client'
import { openCache, type PhotoCache } from '../src/core/cache'
import { scanFolder, type ScanProgress } from '../src/core/scanner'
import type { DetectedFace } from '../src/shared/types'

/**
 * Quét cả cây thư mục từ đầu tới cuối: liệt kê, quét và cache đều là code thật,
 * chỉ có Drive là giả. Các tình huống ở đây đều từng làm hỏng hoặc thiếu ảnh.
 */

const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'

interface FakeNode {
  images?: number
  /** Các file khác: [tên, mimeType]. */
  others?: [string, string][]
  folders?: string[]
  /** Lối tắt: [id đích, mimeType đích]. */
  shortcuts?: [string, string][]
}
type Failure = { status: number; body?: string } | 'mất mạng'

let calls: string[] = []
let peak = 0
/** Các lỗi sẽ trả về lần lượt khi mở từng thư mục. */
let failures: Record<string, Failure[]> = {}

function fakeDrive(tree: Record<string, FakeNode>, { pageSize = 1000, delay = 0 } = {}) {
  let running = 0
  return async (url: string, init?: RequestInit) => {
    const params = new URL(url).searchParams
    const id = /'([^']+)' in parents/.exec(params.get('q')!)![1]!
    calls.push(id)
    peak = Math.max(peak, ++running)
    if (delay) await new Promise((r) => setTimeout(r, delay))
    running--
    if (init?.signal?.aborted) throw new DOMException('dừng', 'AbortError')

    const failure = failures[id]?.shift()
    if (failure === 'mất mạng') throw new TypeError('Failed to fetch')
    if (failure) {
      return { ok: false, status: failure.status, text: async () => failure.body ?? 'hỏng' }
    }

    const node = tree[id] ?? {}
    const all = [
      ...(node.folders ?? []).map((f) => ({ id: f, name: f, mimeType: FOLDER })),
      ...(node.shortcuts ?? []).map(([targetId, targetMimeType], i) => ({
        id: `${id}-sc${i}`,
        name: `Lối tắt ${targetId}`,
        mimeType: SHORTCUT,
        shortcutDetails: { targetId, targetMimeType },
      })),
      ...Array.from({ length: node.images ?? 0 }, (_, i) => ({
        id: `${id}-${i}`,
        name: `${i}.jpg`,
        mimeType: 'image/jpeg',
      })),
      ...(node.others ?? []).map(([name, mimeType]) => ({ id: `${id}-${name}`, name, mimeType })),
    ]
    const at = Number(params.get('pageToken') ?? 0)
    const end = at + pageSize
    return {
      ok: true,
      status: 200,
      json: async () => ({
        files: all.slice(at, end),
        nextPageToken: end < all.length ? String(end) : undefined,
      }),
    }
  }
}

const FACE: DetectedFace = {
  box: [0, 0, 1, 1],
  landmarks: [],
  detScore: 0.9,
  embedding: new Float32Array([1, 0]),
}

let cache: PhotoCache

async function scan(
  root: string,
  { auth = 'T' as DriveAuth, signal = undefined as AbortSignal | undefined, onProgress = (_: ScanProgress) => {} } = {},
) {
  const detected: string[] = []
  const progress = await scanFolder(
    root,
    {
      listImages: (id, report) => listImagesDeep(id, auth, report, { signal, retryBaseMs: 1 }),
      fetchBitmap: async (file) => {
        detected.push(file.id)
        return {} as ImageBitmap
      },
      detectFaces: async () => [FACE],
      getRecord: (id) => cache.get(id),
      save: (r) => cache.put(r),
    },
    onProgress,
    signal,
  )
  return { ...progress, detected }
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  cache = await openCache()
  calls = []
  peak = 0
  failures = {}
})
afterEach(() => vi.unstubAllGlobals())

describe('cây thư mục lớn', () => {
  it('quét đủ, không trùng, và lần hai không tải lại tấm nào', async () => {
    const tree: Record<string, FakeNode> = { R: { folders: [] } }
    for (let d = 0; d < 10; d++) {
      tree.R!.folders!.push(`D${d}`)
      tree[`D${d}`] = { images: 25, folders: [] }
      for (let s = 0; s < 29; s++) {
        tree[`D${d}`]!.folders!.push(`D${d}S${s}`)
        tree[`D${d}S${s}`] = { images: 3 }
      }
    }
    vi.stubGlobal('fetch', fakeDrive(tree, { pageSize: 10 }))

    const first = await scan('R')
    expect(first.done).toBe(10 * 25 + 290 * 3)
    expect(new Set(first.detected).size).toBe(first.detected.length)
    expect(first.visited).toBe(301)
    expect(await cache.getByFolder('R')).toHaveLength(first.done)
    expect(await cache.getByFolder('D3')).toHaveLength(25 + 29 * 3)

    const second = await scan('R')
    expect(second.detected).toEqual([])
    expect(second.skipped).toBe(first.done)
  }, 60_000)

  it('đi hết 12 tầng', async () => {
    const tree: Record<string, FakeNode> = {}
    for (let i = 0; i < 12; i++) tree[`L${i}`] = { images: 1, folders: i < 11 ? [`L${i + 1}`] : [] }
    vi.stubGlobal('fetch', fakeDrive(tree))
    expect((await scan('L0')).done).toBe(12)
  })

  it('mở nhiều thư mục cùng lúc, mỗi thư mục đúng một lần gọi, thứ tự không đổi', async () => {
    const folders = Array.from({ length: 20 }, (_, i) => `F${i}`)
    const tree: Record<string, FakeNode> = { R: { folders } }
    for (const f of folders) tree[f] = { images: 1 }
    vi.stubGlobal('fetch', fakeDrive(tree, { delay: 5 }))

    const { detected } = await scan('R')
    expect(calls).toHaveLength(21)
    expect(peak).toBe(5)
    expect(detected).toEqual(folders.map((f) => `${f}-0`))
  })
})

describe('Drive trục trặc giữa chừng', () => {
  const tree = { R: { folders: ['A', 'B', 'C'] }, A: { images: 2 }, B: { images: 2 }, C: { images: 2 } }
  const rateLimit = JSON.stringify({
    error: { message: 'Rate Limit Exceeded', errors: [{ reason: 'userRateLimitExceeded' }] },
  })

  it.each<[string, Failure]>([
    ['429', { status: 429 }],
    ['503', { status: 503 }],
    ['403 vì gọi quá nhanh', { status: 403, body: rateLimit }],
    ['rớt mạng', 'mất mạng'],
  ])('%s thì thử lại và vẫn đủ ảnh', async (_, failure) => {
    vi.stubGlobal('fetch', fakeDrive(tree))
    failures = { R: [failure], B: [failure, failure] }
    const p = await scan('R')
    expect(p.done).toBe(6)
    expect(p.failedFolders).toEqual([])
  })

  it('thư mục không có quyền: báo tên, không thử lại, quét tiếp các thư mục khác', async () => {
    vi.stubGlobal('fetch', fakeDrive(tree))
    failures = { B: Array(9).fill({ status: 403, body: 'không có quyền' }) }
    const p = await scan('R')
    expect(p.done).toBe(4)
    expect(p.failedFolders).toEqual([{ path: 'B', reason: 'Drive API 403: không có quyền' }])
    expect(calls.filter((c) => c === 'B')).toHaveLength(1)
  })

  it('chính thư mục gốc không mở được thì ném lỗi', async () => {
    vi.stubGlobal('fetch', fakeDrive(tree))
    failures = { R: [{ status: 404 }] }
    await expect(scan('R')).rejects.toThrow('404')
  })

  it('mất mạng hẳn: giữ ảnh đã thấy, báo mọi thư mục còn lại thay vì chờ từng cái', async () => {
    vi.stubGlobal('fetch', fakeDrive(tree))
    failures = { B: Array(9).fill('mất mạng') }
    const p = await scan('R')
    expect(p.done).toBe(2)
    expect(p.failedFolders.map((f) => f.path)).toEqual(['B', 'C'])
  })

  it('bấm Dừng trong lúc liệt kê thì dừng, không tính là thư mục lỗi', async () => {
    vi.stubGlobal('fetch', fakeDrive(tree, { delay: 5 }))
    const ac = new AbortController()
    const p = await scan('R', { signal: ac.signal, onProgress: (x) => x.visited === 1 && ac.abort() })
    expect(p.done).toBe(0)
    expect(p.failedFolders).toEqual([])
  })
})

describe('không âm thầm bỏ sót', () => {
  it('đếm ảnh HEIC và RAW, kể cả khi Drive không nhận ra định dạng', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({
        R: {
          images: 1,
          others: [
            ['a.heic', 'image/heif'],
            ['b.CR3', 'application/octet-stream'],
            ['ghi-chu.bin', 'application/octet-stream'],
          ],
        },
      }),
    )
    const p = await scan('R')
    expect(p.done).toBe(1)
    expect(p.unreadable).toBe(2)
  })

  it('đi theo lối tắt tới thư mục và tới ảnh', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({ R: { shortcuts: [['X', FOLDER], ['anh-le', 'image/jpeg']] }, X: { images: 3 } }),
    )
    const p = await scan('R')
    expect(p.detected.sort()).toEqual(['X-0', 'X-1', 'X-2', 'anh-le'])
  })

  it('lối tắt trỏ ngược lên gốc không gây quét lặp', async () => {
    vi.stubGlobal('fetch', fakeDrive({ R: { folders: ['A'] }, A: { images: 1, shortcuts: [['R', FOLDER]] } }))
    expect((await scan('R')).done).toBe(1)
    expect(calls).toEqual(['R', 'A'])
  })

  it('ảnh vừa nằm trong thư mục vừa có lối tắt: quét một lần, tìm được từ cả hai nơi', async () => {
    vi.stubGlobal(
      'fetch',
      fakeDrive({ R: { folders: ['A', 'B'] }, A: { images: 1 }, B: { shortcuts: [['A-0', 'image/jpeg']] } }),
    )
    expect((await scan('R')).detected).toEqual(['A-0'])
    expect(await cache.getByFolder('A')).toHaveLength(1)
    expect(await cache.getByFolder('B')).toHaveLength(1)

    // Quét lại không được để hai chỗ đứng ghi đè nhau.
    const put = vi.spyOn(cache, 'put')
    await scan('R')
    expect(put).not.toHaveBeenCalled()
    expect((await cache.getByFolder('R'))[0]!.folderPath).toBe('A')
  })

  it('báo tiến độ cả khi toàn thư mục rỗng', async () => {
    const folders = Array.from({ length: 30 }, (_, i) => `E${i}`)
    vi.stubGlobal('fetch', fakeDrive({ R: { folders } }))
    const seen: number[] = []
    await scan('R', { onProgress: (p) => p.listing && seen.push(p.visited) })
    expect(seen).toContain(15)
    expect(Math.max(...seen)).toBe(31)
  })
})

describe('nhãn thư mục theo chỗ đang đứng', () => {
  const tree = { R: { folders: ['DAY1'] }, DAY1: { folders: ['CI'] }, CI: { images: 1 } }
  const label = async (id: string) => (await cache.getByFolder(id))[0]!.folderPath

  it.each([
    ['quét trong trước, ngoài sau', ['CI', 'R']],
    ['quét ngoài trước, trong sau', ['R', 'CI']],
  ])('%s thì nhãn vẫn đúng ở mọi tầng', async (_, order) => {
    vi.stubGlobal('fetch', fakeDrive(tree))
    for (const root of order) await scan(root)
    expect(await label('R')).toBe('DAY1/CI')
    expect(await label('DAY1')).toBe('CI')
    expect(await label('CI')).toBe('')
  })
})
