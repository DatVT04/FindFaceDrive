import type { DriveFile } from '../shared/types'
import {
  resizeThumbnailLink,
  fallbackThumbnailUrl,
  originalMediaUrl,
} from './drive-urls'

const API = 'https://www.googleapis.com/drive/v3/files'

/** Chỉ những định dạng trình duyệt giải mã được. HEIC/RAW nằm ngoài phạm vi. */
const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/webp'])

/** Ảnh 1024px chỉ ~100KB; quá ngần này là có gì đó sai chứ không phải mạng chậm. */
const FETCH_TIMEOUT_MS = 30_000

export class DriveError extends Error {
  constructor(public status: number, message: string) {
    super(`Drive API ${status}: ${message}`)
  }
}

/**
 * Drive trả lỗi dưới dạng JSON lồng nhiều tầng, dài cả chục dòng. Dội nguyên
 * văn lên giao diện thì người dùng không đọc nổi, nên bóc lấy đúng câu thông
 * báo. Giữ nguyên văn nếu không phải JSON — thà dài còn hơn mất thông tin.
 */
export function extractDriveErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string }
    if (typeof parsed.error === 'string') return parsed.error
    if (parsed.error?.message) return parsed.error.message
  } catch {
    // Không phải JSON.
  }
  return body.trim() || 'không rõ nguyên nhân'
}

async function driveError(res: Response): Promise<DriveError> {
  return new DriveError(res.status, extractDriveErrorMessage(await res.text()))
}

/**
 * Liệt kê ảnh trong folder. Trả về async iterable để tầng quét bắt đầu xử lý
 * ngay từ trang đầu thay vì chờ liệt kê xong cả nghìn file.
 */
export async function* listImages(
  folderId: string,
  token: string,
): AsyncGenerator<DriveFile> {
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and mimeType contains 'image/' and trashed=false`,
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,thumbnailLink)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      orderBy: 'name',
    })
    if (pageToken) params.set('pageToken', pageToken)

    const res = await fetch(`${API}?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) throw await driveError(res)

    const body = (await res.json()) as {
      nextPageToken?: string
      files?: DriveFile[]
    }

    for (const f of body.files ?? []) {
      if (SUPPORTED.has(f.mimeType)) yield f
    }
    pageToken = body.nextPageToken
  } while (pageToken)
}

/**
 * Tải ảnh ở cỡ vừa để nhận diện. Ba tầng dự phòng vì thumbnailLink của Drive
 * hết hạn sau vài giờ và đôi khi bị chặn CORS.
 */
export async function fetchImageBlob(
  file: DriveFile,
  token: string,
  size: number,
): Promise<Blob> {
  const candidates = [
    resizeThumbnailLink(file.thumbnailLink, size),
    fallbackThumbnailUrl(file.id, size),
    originalMediaUrl(file.id),
  ].filter((u): u is string => u !== null)

  const problems: string[] = []
  for (const url of candidates) {
    // Chỉ endpoint googleapis.com mới nhận Bearer token; hai cái kia dùng cookie.
    const headers = url.startsWith(API) ? { Authorization: `Bearer ${token}` } : undefined
    try {
      // Không có timeout thì một request treo sẽ chiếm một luồng vĩnh viễn.
      // Sáu luồng cùng treo là cả mẻ quét đứng im ở 0 mà không báo lỗi gì.
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      if (res.ok) return res.blob()
      problems.push(`${new URL(url).hostname} trả về ${res.status}`)
    } catch (err) {
      const reason =
        err instanceof DOMException && err.name === 'TimeoutError'
          ? `quá ${FETCH_TIMEOUT_MS / 1000}s không phản hồi`
          : String(err)
      problems.push(`${new URL(url).hostname}: ${reason}`)
    }
  }
  throw new DriveError(0, `không tải được ${file.name} — ${problems.join('; ')}`)
}

/** Ảnh gốc, chỉ gọi khi người dùng bấm tải xuống. */
export async function fetchOriginal(
  fileId: string,
  token: string,
): Promise<Blob> {
  const res = await fetch(originalMediaUrl(fileId), {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw await driveError(res)
  return res.blob()
}
