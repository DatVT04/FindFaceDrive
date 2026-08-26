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
  listImages: (folderId: string) => AsyncIterable<DriveFile>
  fetchBitmap: (file: DriveFile) => Promise<ImageBitmap>
  detectFaces: (bitmap: ImageBitmap) => Promise<DetectedFace[]>
  alreadyScanned: (folderId: string) => Promise<Set<string>>
  save: (record: PhotoRecord) => Promise<void>
}

export interface ScanProgress {
  total: number
  done: number
  failed: number
  skipped: number
  /**
   * Lý do của lần hỏng đầu tiên. Trước đây lỗi bị đếm thầm, người dùng chỉ
   * thấy một con số mà không biết vì sao — không đủ để sửa được gì.
   */
  firstError?: string
}

/**
 * Quét toàn bộ ảnh chưa có trong cache của một folder.
 * Ghi cache ngay sau từng ảnh, nên đóng panel giữa chừng thì lần sau chỉ quét
 * phần còn thiếu chứ không làm lại từ đầu.
 */
export async function scanFolder(
  folderId: string,
  deps: ScanDeps,
  onProgress: (p: ScanProgress) => void,
  signal?: AbortSignal,
): Promise<ScanProgress> {
  const scanned = await deps.alreadyScanned(folderId)

  const pending: DriveFile[] = []
  let skipped = 0
  for await (const f of deps.listImages(folderId)) {
    if (scanned.has(f.id)) skipped++
    else pending.push(f)
    if (signal?.aborted) break
  }

  const progress: ScanProgress = { total: pending.length, done: 0, failed: 0, skipped }
  onProgress({ ...progress })

  await mapWithLimit(
    pending,
    CONCURRENCY,
    async (file) => {
      try {
        const bitmap = await deps.fetchBitmap(file)
        const faces = await deps.detectFaces(bitmap)

        await deps.save({
          fileId: file.id,
          folderId,
          name: file.name,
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
