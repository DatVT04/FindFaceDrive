import { ENGINE_VERSION, type PhotoRecord } from '../shared/types'

const DB_NAME = 'findfacedrive'
/**
 * v2: thêm chỉ mục folderIds (multiEntry) để một ảnh thuộc về cả thư mục chứa
 * nó lẫn mọi thư mục cha. Record cũ của v1 được nâng cấp ngay trong
 * onupgradeneeded, nên người dùng không phải quét lại từ đầu.
 */
const DB_VERSION = 2
const STORE = 'photos'

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export interface PhotoCache {
  put(record: PhotoRecord): Promise<void>
  get(fileId: string): Promise<PhotoRecord | undefined>
  getByFolder(folderId: string): Promise<PhotoRecord[]>
  scannedFileIds(folderId: string): Promise<Set<string>>
  clearFolder(folderId: string): Promise<void>
}

/**
 * Nâng record v1 (chỉ có folderId) lên v2 và giữ hai trường thống nhất.
 *
 * Ràng buộc folderId luôn nằm trong folderIds là cố ý: ai đó sửa folderId mà
 * quên folderIds thì record biến mất khỏi thư mục của chính nó, mà không có
 * lỗi nào nổ ra — chỉ là tìm mãi không ra ảnh.
 */
function upgradeRecord(rec: PhotoRecord): PhotoRecord {
  const ids = rec.folderIds?.length ? rec.folderIds : [rec.folderId]
  return {
    ...rec,
    folderIds: ids.includes(rec.folderId) ? ids : [rec.folderId, ...ids],
    folderPath: rec.folderPath ?? '',
  }
}

function connect(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)

    req.onupgradeneeded = (event) => {
      const database = req.result
      const store = event.oldVersion < 1
        ? database.createObjectStore(STORE, { keyPath: 'fileId' })
        : req.transaction!.objectStore(STORE)

      if (!store.indexNames.contains('folderId')) {
        store.createIndex('folderId', 'folderId', { unique: false })
      }
      if (!store.indexNames.contains('folderIds')) {
        store.createIndex('folderIds', 'folderIds', { unique: false, multiEntry: true })
      }

      // Record cũ chưa có mảng folderIds thì chỉ mục multiEntry bỏ qua nó —
      // tìm theo thư mục sẽ ra rỗng dù dữ liệu vẫn nằm đó. Phải điền ngay đây,
      // trong chính transaction nâng cấp.
      if (event.oldVersion >= 1 && event.oldVersion < 2) {
        store.openCursor().onsuccess = (e) => {
          const cursor = (e.target as IDBRequest<IDBCursorWithValue>).result
          if (!cursor) return
          const rec = cursor.value as PhotoRecord
          if (!rec.folderIds?.length) cursor.update(upgradeRecord(rec))
          cursor.continue()
        }
      }
    }

    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/**
 * Chrome có thể tự đóng kết nối giữa chừng: máy sắp đầy ổ đĩa, dữ liệu trình
 * duyệt bị xoá, hay kho dữ liệu gặp lỗi. Mọi thao tác sau đó đều hỏng với "The
 * database connection is closing", và cả lượt quét nghìn ảnh dừng theo.
 */
function connectionLost(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    ['InvalidStateError', 'AbortError', 'UnknownError'].includes(err.name)
  )
}

export async function openCache(): Promise<PhotoCache> {
  let current: Promise<IDBDatabase> | null = null

  function open(): Promise<IDBDatabase> {
    if (current) return current
    const opening: Promise<IDBDatabase> = connect().then(
      (conn) => {
        // Chỉ bỏ đúng kết nối này. Sự kiện close có thể tới muộn, sau khi đã mở
        // kết nối mới; xoá nhầm cái mới thì lại phải mở thêm cái nữa.
        const drop = () => {
          if (current === opening) current = null
        }
        // Bị đóng bất thường thì lần sau mở kết nối mới, không dùng lại cái chết.
        conn.onclose = drop
        // Một chỗ khác cần nâng cấp kho dữ liệu: nhường đi thay vì chặn nó lại.
        conn.onversionchange = () => {
          conn.close()
          drop()
        }
        return conn
      },
      (err: unknown) => {
        if (current === opening) current = null
        throw err
      },
    )
    current = opening
    return opening
  }

  /** Mọi thao tác đều ghi đè hoặc chỉ đọc, nên làm lại một lần là an toàn. */
  async function run<T>(op: (conn: IDBDatabase) => Promise<T>): Promise<T> {
    const using = open()
    try {
      return await op(await using)
    } catch (err) {
      if (!connectionLost(err)) throw err
      if (current === using) current = null
      return op(await open())
    }
  }

  await open()

  function readFolder(folderId: string): Promise<PhotoRecord[]> {
    return run(async (conn) => {
      const tx = conn.transaction(STORE, 'readonly')
      const index = tx.objectStore(STORE).index('folderIds')
      const all = await promisify(index.getAll(IDBKeyRange.only(folderId)))
      // Record sinh bởi model khác thuộc một không gian đặc trưng khác. Trộn vào
      // sẽ cho kết quả sai mà không hề báo lỗi, nên loại thẳng.
      return (all as PhotoRecord[])
        .filter((r) => r.engineVersion === ENGINE_VERSION)
        .map((r) => ({ ...r, folderPath: r.folderPaths?.[folderId] ?? r.folderPath ?? '' }))
    })
  }

  return {
    put: (record) =>
      run(async (conn) => {
        const tx = conn.transaction(STORE, 'readwrite')
        await promisify(tx.objectStore(STORE).put(upgradeRecord(record)))
      }),

    get: (fileId) =>
      run(async (conn) => {
        const tx = conn.transaction(STORE, 'readonly')
        const rec = await promisify(tx.objectStore(STORE).get(fileId))
        return rec ? upgradeRecord(rec as PhotoRecord) : undefined
      }),

    getByFolder: readFolder,

    async scannedFileIds(folderId) {
      const records = await readFolder(folderId)
      return new Set(records.map((r) => r.fileId))
    },

    clearFolder: (folderId) =>
      run(async (conn) => {
        const tx = conn.transaction(STORE, 'readwrite')
        const store = tx.objectStore(STORE)
        const keys = await promisify(
          store.index('folderIds').getAllKeys(IDBKeyRange.only(folderId)),
        )
        for (const k of keys) await promisify(store.delete(k as IDBValidKey))
      }),
  }
}
