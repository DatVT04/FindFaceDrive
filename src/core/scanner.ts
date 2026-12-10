import type { FoundImage } from './drive-client'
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
  listImages: (folderId: string) => AsyncIterable<FoundImage>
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
  /** Số thư mục đã duyệt qua, kể cả thư mục gốc. */
  folders: number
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
    listing: true,
  }

  const pending: FoundImage[] = []
  const foldersSeen = new Set<string>()

  // Thư mục ngoài cùng thường không chứa ảnh nào, chỉ toàn thư mục con. Không
  // báo gì ở đây thì panel đứng trơ cho tới tận khi gặp tấm ảnh đầu tiên.
  onProgress({ ...progress })

  for await (const found of deps.listImages(folderId)) {
    const existing = await deps.getRecord(found.file.id)

    if (existing && existing.engineVersion === ENGINE_VERSION) {
      // Ảnh này đã quét ở lần trước, có thể từ một thư mục khác trong cây.
      // Chỉ cần ghi thêm các thư mục cha còn thiếu là tìm theo thư mục nào
      // cũng ra — rẻ hơn hẳn tải và nhận diện lại.
      const missing = found.ancestors.filter((id) => !existing.folderIds.includes(id))
      if (missing.length > 0) {
        await deps.save({ ...existing, folderIds: [...existing.folderIds, ...missing] })
      }
      progress.skipped++
    } else {
      pending.push(found)
      progress.total++
    }

    const parent = found.ancestors[0] ?? folderId
    const newFolder = !foldersSeen.has(parent)
    foldersSeen.add(parent)
    progress.folders = foldersSeen.size
    progress.currentFolder = found.path

    // Một nghìn ảnh là một nghìn lần vẽ lại nếu báo sau từng file. Báo khi sang
    // thư mục mới và thưa thớt ở giữa là đủ để người dùng thấy nó đang chạy.
    if (newFolder || (progress.total + progress.skipped) % 50 === 0) {
      onProgress({ ...progress })
    }
    if (signal?.aborted) break
  }

  progress.listing = false
  progress.currentFolder = undefined
  onProgress({ ...progress })

  await mapWithLimit(
    pending,
    CONCURRENCY,
    async ({ file, ancestors, path }) => {
      try {
        const bitmap = await deps.fetchBitmap(file)
        const faces = await deps.detectFaces(bitmap)

        await deps.save({
          fileId: file.id,
          folderId: ancestors[0] ?? folderId,
          folderIds: ancestors.length > 0 ? ancestors : [folderId],
          name: file.name,
          folderPath: path,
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
