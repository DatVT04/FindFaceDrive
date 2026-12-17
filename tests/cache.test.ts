import 'fake-indexeddb/auto'
import { IDBFactory, forceCloseDatabase } from 'fake-indexeddb'
import { describe, it, expect, beforeEach } from 'vitest'
import { openCache, type PhotoCache } from '../src/core/cache'
import type { PhotoRecord } from '../src/shared/types'

function rec(fileId: string, engineVersion = 'buffalo_s@1'): PhotoRecord {
  return {
    fileId,
    folderId: 'F1',
    folderIds: ['F1'],
    folderPath: '',
    name: `${fileId}.jpg`,
    modifiedTime: '2026-01-01T00:00:00Z',
    faces: [{ box: [0, 0, 5, 5], detScore: 0.9, embedding: new Float32Array([1, 0, 0]) }],
    engineVersion,
    scannedAt: 1,
  }
}

describe('PhotoCache', () => {
  let cache: PhotoCache

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory()
    cache = await openCache()
  })

  it('ghi rồi đọc lại được một record', async () => {
    await cache.put(rec('a'))
    const all = await cache.getByFolder('F1')
    expect(all).toHaveLength(1)
    expect(all[0]!.fileId).toBe('a')
  })

  it('giữ nguyên Float32Array sau khi đọc lại', async () => {
    await cache.put(rec('a'))
    const all = await cache.getByFolder('F1')
    expect(all[0]!.faces[0]!.embedding).toBeInstanceOf(Float32Array)
    expect(Array.from(all[0]!.faces[0]!.embedding)).toEqual([1, 0, 0])
  })

  it('chỉ trả về record của đúng folder được hỏi', async () => {
    await cache.put(rec('a'))
    await cache.put({ ...rec('b'), folderId: 'F2', folderIds: ['F2'] })
    const all = await cache.getByFolder('F1')
    expect(all.map((r) => r.fileId)).toEqual(['a'])
  })

  it('bỏ qua record có engineVersion cũ', async () => {
    await cache.put(rec('cu', 'buffalo_s@0'))
    await cache.put(rec('moi'))
    const all = await cache.getByFolder('F1')
    expect(all.map((r) => r.fileId)).toEqual(['moi'])
  })

  it('scannedFileIds trả về đúng tập id đã quét của folder', async () => {
    await cache.put(rec('a'))
    await cache.put(rec('b'))
    const ids = await cache.scannedFileIds('F1')
    expect([...ids].sort()).toEqual(['a', 'b'])
  })

  it('scannedFileIds không tính record có engineVersion cũ', async () => {
    await cache.put(rec('cu', 'buffalo_s@0'))
    const ids = await cache.scannedFileIds('F1')
    expect(ids.size).toBe(0)
  })

  it('ghi đè record khi put lại cùng fileId', async () => {
    await cache.put(rec('a'))
    await cache.put({ ...rec('a'), name: 'ten-moi.jpg' })
    const all = await cache.getByFolder('F1')
    expect(all).toHaveLength(1)
    expect(all[0]!.name).toBe('ten-moi.jpg')
  })

  it('clearFolder xoá hết record của folder đó', async () => {
    await cache.put(rec('a'))
    await cache.clearFolder('F1')
    expect(await cache.getByFolder('F1')).toEqual([])
  })
})

describe('PhotoCache theo cây thư mục', () => {
  let cache: PhotoCache

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory()
    cache = await openCache()
  })

  it('tìm được ảnh khi hỏi bằng thư mục cha', async () => {
    await cache.put({ ...rec('a'), folderId: 'DAY1', folderIds: ['DAY1', 'GOC'] })
    const all = await cache.getByFolder('GOC')
    expect(all.map((r) => r.fileId)).toEqual(['a'])
  })

  it('tìm được chính ảnh đó khi hỏi bằng thư mục con', async () => {
    await cache.put({ ...rec('a'), folderId: 'DAY1', folderIds: ['DAY1', 'GOC'] })
    const all = await cache.getByFolder('DAY1')
    expect(all.map((r) => r.fileId)).toEqual(['a'])
  })

  it('get trả về record theo fileId bất kể thư mục nào', async () => {
    await cache.put({ ...rec('a'), folderId: 'DAY1', folderIds: ['DAY1'] })
    expect((await cache.get('a'))?.folderId).toBe('DAY1')
    expect(await cache.get('khong-co')).toBeUndefined()
  })

  it('luôn giữ folderId nằm trong folderIds', async () => {
    // Gọi sai: đổi thư mục mà quên mảng. Không được để record biến mất.
    await cache.put({ ...rec('a'), folderId: 'F2', folderIds: ['F9'] })
    expect((await cache.getByFolder('F2')).map((r) => r.fileId)).toEqual(['a'])
  })

  it('clearFolder xoá cả ảnh nằm trong thư mục con', async () => {
    await cache.put({ ...rec('a'), folderId: 'DAY1', folderIds: ['DAY1', 'GOC'] })
    await cache.clearFolder('GOC')
    expect(await cache.getByFolder('DAY1')).toEqual([])
  })
})

describe('Chrome đóng ngang kho dữ liệu', () => {
  /** Mở cache và giữ lại kết nối nó đang dùng, để test đóng ngang được. */
  async function openWatched() {
    globalThis.indexedDB = new IDBFactory()
    const conns: IDBDatabase[] = []
    const realOpen = indexedDB.open.bind(indexedDB)
    indexedDB.open = (name: string, version?: number) => {
      const req = realOpen(name, version)
      req.addEventListener('success', () => conns.push(req.result))
      return req
    }
    return { cache: await openCache(), conns }
  }

  it('tự mở lại rồi ghi tiếp, dữ liệu cũ vẫn còn', async () => {
    const { cache, conns } = await openWatched()
    await cache.put(rec('a'))

    forceCloseDatabase(conns[0] as never)
    await cache.put(rec('b'))

    expect((await cache.getByFolder('F1')).map((r) => r.fileId).sort()).toEqual(['a', 'b'])
    expect(conns).toHaveLength(2)
  })

  it('đóng đúng lúc đang thao tác thì làm lại thao tác đó', async () => {
    const { cache, conns } = await openWatched()
    await cache.put(rec('a'))

    // Chrome đã đóng kết nối nhưng sự kiện close chưa kịp tới.
    const dead = conns[0]!
    dead.transaction = () => {
      throw new DOMException('The database connection is closing.', 'InvalidStateError')
    }
    expect(await cache.get('a')).toBeDefined()
    expect(conns).toHaveLength(2)
  })

  it('lỗi khác thì vẫn báo ra, không lặp lại vô ích', async () => {
    const { cache, conns } = await openWatched()
    conns[0]!.transaction = () => {
      throw new DOMException('hỏng', 'DataError')
    }
    await expect(cache.get('a')).rejects.toThrow('hỏng')
    expect(conns).toHaveLength(1)
  })
})
