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

/** Thư mục con trực tiếp của một thư mục. */
async function* listSubfolders(
  folderId: string,
  token: string,
): AsyncGenerator<{ id: string; name: string }> {
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q:
        `'${folderId}' in parents and ` +
        `mimeType='application/vnd.google-apps.folder' and trashed=false`,
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name)',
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
      files?: { id: string; name: string }[]
    }

    for (const f of body.files ?? []) yield f
    pageToken = body.nextPageToken
  } while (pageToken)
}

/** Một ảnh tìm được, kèm chỗ đứng của nó trong cây thư mục. */
export interface FoundImage {
  file: DriveFile
  /**
   * Thư mục chứa ảnh rồi lần lượt các thư mục cha, phần tử cuối là gốc lần quét.
   * Ảnh nằm ngay ở gốc thì mảng chỉ có một phần tử.
   */
  ancestors: string[]
  /** Đường dẫn hiển thị tính từ gốc, ví dụ "DAY 1/Check In". Rỗng nếu ở ngay gốc. */
  path: string
}

/**
 * Giới hạn chiều sâu. Thư mục ảnh sự kiện hiếm khi quá ba bốn tầng; đặt mức này
 * để một cấu trúc bất thường không biến thành hàng nghìn lượt gọi API.
 */
const MAX_DEPTH = 8

/**
 * Liệt kê ảnh trong thư mục VÀ mọi thư mục con.
 *
 * Người dùng thường đứng ở thư mục sự kiện ngoài cùng, bên trong chia theo ngày
 * hay theo buổi. Chỉ quét đúng một tầng thì đứng ở ngoài sẽ không ra ảnh nào mà
 * cũng chẳng báo gì — trông hệt như extension hỏng.
 *
 * Duyệt theo chiều rộng để ảnh ở ngay gốc ra trước, và báo tên thư mục qua
 * onFolder để giao diện cho thấy nó đang đi tới đâu thay vì đứng im.
 */
export async function* listImagesDeep(
  rootId: string,
  token: string,
  onFolder?: (path: string, count: number) => void,
): AsyncGenerator<FoundImage> {
  // Shortcut hoặc thư mục được chia sẻ chéo có thể tạo vòng lặp; đi hai lần vào
  // cùng một thư mục là quét lặp vô tận.
  const seen = new Set<string>([rootId])
  const queue: { id: string; path: string; ancestors: string[] }[] = [
    { id: rootId, path: '', ancestors: [rootId] },
  ]
  let visited = 0

  while (queue.length > 0) {
    const node = queue.shift()!
    visited++
    onFolder?.(node.path, visited)

    for await (const file of listImages(node.id, token)) {
      yield { file, ancestors: node.ancestors, path: node.path }
    }

    if (node.ancestors.length >= MAX_DEPTH) continue

    for await (const sub of listSubfolders(node.id, token)) {
      if (seen.has(sub.id)) continue
      seen.add(sub.id)
      queue.push({
        id: sub.id,
        path: node.path ? `${node.path}/${sub.name}` : sub.name,
        ancestors: [sub.id, ...node.ancestors],
      })
    }
  }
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
