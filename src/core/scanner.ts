import type { FoundImage, ListReport } from './drive-client'
import { mapWithLimit } from '../shared/concurrency'
import {
  ENGINE_VERSION,
  type DetectedFace,
  type DriveFile,
  type PhotoRecord,
} from '../shared/types'

/** Drive chặn nếu bắn quá nhiều request cùng lúc; 6 là mức an toàn. */
const CONCURRENCY = 6

export interface ScanDeps {
  listImages: (folderId: string, report: ListReport) => AsyncIterable<FoundImage>
  fetchBitmap: (file: DriveFile) => Promise<ImageBitmap>
  detectFaces: (bitmap: ImageBitmap) => Promise<DetectedFace[]>
  /** Record đã lưu của một ảnh, bất kể trước đó quét từ thư mục nào. */
  getRecord: (fileId: string) => Promise<PhotoRecord | undefined>
  save: (record: PhotoRecord) => Promise<void>
}

export interface ScanProgress {
  total: number
  done: number
  failed: number
  skipped: number
  /** Số thư mục có ảnh. */
  folders: number
  /** Số thư mục đã mở ra xem, kể cả thư mục rỗng. */
  visited: number
  /** Ảnh có trong thư mục nhưng trình duyệt không đọc được (HEIC, RAW...). */
  unreadable: number
  /** Thư mục con không mở được, kèm lý do. Ảnh bên trong chưa được quét. */
  failedFolders: { path: string; reason: string }[]
  /** Còn đang đi liệt kê file nên total chưa phải con số cuối. */
  listing: boolean
  /** Thư mục đang liệt kê, để người dùng thấy nó đi tới đâu. */
  currentFolder?: string
  /**
   * Lý do của lần hỏng đầu tiên. Trước đây lỗi bị đếm thầm, người dùng chỉ
   * thấy một con số mà không biết vì sao — không đủ để sửa được gì.
   */
  firstError?: string
}

/**
 * Ghi thêm chỗ đứng vừa thấy vào record đã có. Trả về null nếu không có gì mới,
 * để khỏi ghi lại cả nghìn record mỗi lần quét lại.
 *
 * `overwrite` là false khi cùng một ảnh gặp lần thứ hai trong lượt quét (qua
 * lối tắt): giữ đường dẫn gặp trước, nếu không hai chỗ sẽ ghi đè nhau mãi.
 */
function addPlaces(rec: PhotoRecord, found: FoundImage, overwrite: boolean): PhotoRecord | null {
  const missing = found.ancestors.filter((id) => !rec.folderIds.includes(id))
  const paths = { ...rec.folderPaths }
  let changed = missing.length > 0

  for (const id of found.ancestors) {
    const path = found.paths[id] ?? ''
    if (paths[id] === path || (paths[id] !== undefined && !overwrite)) continue
    paths[id] = path
    changed = true
  }
  return changed ? { ...rec, folderIds: [...rec.folderIds, ...missing], folderPaths: paths } : null
}

/**
 * Quét toàn bộ ảnh chưa có trong cache của một thư mục và mọi thư mục con.
 * Ghi cache ngay sau từng ảnh, nên đóng panel giữa chừng thì lần sau chỉ quét
 * phần còn thiếu chứ không làm lại từ đầu.
 */
export async function scanFolder(
  folderId: string,
  deps: ScanDeps,
  onProgress: (p: ScanProgress) => void,
  signal?: AbortSignal,
): Promise<ScanProgress> {
  const progress: ScanProgress = {
    total: 0,
    done: 0,
    failed: 0,
    skipped: 0,
    folders: 0,
    visited: 0,
    unreadable: 0,
    failedFolders: [],
    listing: true,
  }

  // Theo fileId: một ảnh có thể xuất hiện hai lần qua lối tắt, mà quét hai lần
  // thì vừa tốn công vừa để bản sau xoá mất chỗ đứng của bản trước.
  const pending = new Map<string, FoundImage>()
  const seenFiles = new Set<string>()
  const foldersSeen = new Set<string>()

  // Thư mục ngoài cùng thường không chứa ảnh nào, chỉ toàn thư mục con. Không
  // báo gì ở đây thì panel đứng trơ cho tới tận khi gặp tấm ảnh đầu tiên.
  onProgress({ ...progress })

  const report: ListReport = {
    onFolder(path, visited) {
      progress.visited = visited
      progress.currentFolder = path
      onProgress({ ...progress })
    },
    onUnreadable(count) {
      progress.unreadable += count
    },
    onFolderError(path, reason) {
      progress.failedFolders = [...progress.failedFolders, { path, reason }]
      onProgress({ ...progress })
    },
  }

  for await (const found of deps.listImages(folderId, report)) {
    const id = found.file.id
    const first = !seenFiles.has(id)
    seenFiles.add(id)

    const waiting = pending.get(id)
    const existing = waiting ? undefined : await deps.getRecord(id)

    if (waiting) {
      pending.set(id, {
        ...waiting,
        ancestors: [...new Set([...waiting.ancestors, ...found.ancestors])],
        paths: { ...found.paths, ...waiting.paths },
      })
    } else if (existing && existing.engineVersion === ENGINE_VERSION) {
      // Ảnh này đã quét ở lần trước, có thể từ một thư mục khác trong cây.
      // Chỉ cần ghi thêm các thư mục cha còn thiếu là tìm theo thư mục nào
      // cũng ra — rẻ hơn hẳn tải và nhận diện lại.
      const updated = addPlaces(existing, found, first)
      if (updated) await deps.save(updated)
      if (first) progress.skipped++
    } else {
      pending.set(id, found)
      progress.total++
    }

    foldersSeen.add(found.ancestors[0] ?? folderId)
    progress.folders = foldersSeen.size

    // Một nghìn ảnh là một nghìn lần vẽ lại nếu báo sau từng file; báo thưa thớt
    // là đủ để người dùng thấy nó đang chạy.
    if (seenFiles.size % 50 === 0) onProgress({ ...progress })
    if (signal?.aborted) break
  }

  progress.listing = false
  progress.currentFolder = undefined
  onProgress({ ...progress })

  await mapWithLimit(
    [...pending.values()],
    CONCURRENCY,
    async ({ file, ancestors, path, paths }) => {
      try {
        const bitmap = await deps.fetchBitmap(file)
        const faces = await deps.detectFaces(bitmap)

        await deps.save({
          fileId: file.id,
          folderId: ancestors[0] ?? folderId,
          folderIds: ancestors.length > 0 ? ancestors : [folderId],
          name: file.name,
          folderPath: path,
          folderPaths: paths,
          modifiedTime: file.modifiedTime,
          // Bỏ landmarks: chỉ cần lúc căn chỉnh, giữ lại chỉ tốn chỗ.
          faces: faces.map((f) => ({
            box: f.box,
            detScore: f.detScore,
            embedding: f.embedding,
          })),
          engineVersion: ENGINE_VERSION,
          scannedAt: Date.now(),
        })

        progress.done++
      } catch (err) {
        progress.failed++
        progress.firstError ??= err instanceof Error ? err.message : String(err)
        throw err
      } finally {
        onProgress({ ...progress })
      }
    },
    signal,
  )

  return { ...progress }
}
