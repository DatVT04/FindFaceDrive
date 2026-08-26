import type { DriveFile } from '../shared/types'
import {
  resizeThumbnailLink,
  fallbackThumbnailUrl,
  originalMediaUrl,
} from './drive-urls'

const API = 'https://www.googleapis.com/drive/v3/files'

/** Chỉ những định dạng trình duyệt giải mã được. HEIC/RAW nằm ngoài phạm vi. */
const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/webp'])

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

  let lastStatus = 0
  for (const url of candidates) {
    // Chỉ endpoint googleapis.com mới nhận Bearer token; hai cái kia dùng cookie.
    const init = url.startsWith(API)
      ? { headers: { Authorization: `Bearer ${token}` } }
      : {}
    const res = await fetch(url, init)
    if (res.ok) return res.blob()
    lastStatus = res.status
  }
  throw new DriveError(lastStatus, `không tải được ảnh ${file.name}`)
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
