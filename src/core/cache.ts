import { ENGINE_VERSION, type PhotoRecord } from '../shared/types'

const DB_NAME = 'findfacedrive'
const DB_VERSION = 1
const STORE = 'photos'

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export interface PhotoCache {
  put(record: PhotoRecord): Promise<void>
  getByFolder(folderId: string): Promise<PhotoRecord[]>
  scannedFileIds(folderId: string): Promise<Set<string>>
  clearFolder(folderId: string): Promise<void>
}

export async function openCache(): Promise<PhotoCache> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'fileId' })
      store.createIndex('folderId', 'folderId', { unique: false })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

  async function readFolder(folderId: string): Promise<PhotoRecord[]> {
    const tx = db.transaction(STORE, 'readonly')
    const index = tx.objectStore(STORE).index('folderId')
    const all = await promisify(index.getAll(IDBKeyRange.only(folderId)))
    // Record sinh bởi model khác thuộc một không gian đặc trưng khác. Trộn vào
    // sẽ cho kết quả sai mà không hề báo lỗi, nên loại thẳng.
    return (all as PhotoRecord[]).filter((r) => r.engineVersion === ENGINE_VERSION)
  }

  return {
    async put(record) {
      const tx = db.transaction(STORE, 'readwrite')
      await promisify(tx.objectStore(STORE).put(record))
    },

    getByFolder: readFolder,

    async scannedFileIds(folderId) {
      const records = await readFolder(folderId)
      return new Set(records.map((r) => r.fileId))
    },

    async clearFolder(folderId) {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const keys = await promisify(
        store.index('folderId').getAllKeys(IDBKeyRange.only(folderId)),
      )
      for (const k of keys) await promisify(store.delete(k as IDBValidKey))
    },
  }
}
