import type { DriveFile } from '../shared/types'
import { retryWithBackoff } from '../shared/concurrency'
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
  constructor(
    public status: number,
    message: string,
    /** Lỗi tạm thời (quá tải, rớt mạng): chờ một chút rồi gọi lại là được. */
    public temporary = false,
  ) {
    super(status > 0 ? `Drive API ${status}: ${message}` : message)
  }
}

/**
 * Nguồn token: một chuỗi cố định, hoặc một hàm bọc biết tự xin token mới khi
 * gặp 401. Quét thư mục lớn có thể lâu hơn tuổi thọ một giờ của token, nên
 * code thật luôn phải đưa vào hàm bọc (withToken).
 */
export type DriveAuth = string | (<T>(fn: (token: string) => Promise<T>) => Promise<T>)

function call<T>(auth: DriveAuth, fn: (token: string) => Promise<T>): Promise<T> {
  return typeof auth === 'string' ? fn(auth) : auth(fn)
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

/** 403 vừa là "không có quyền" vừa là "gọi quá nhanh"; chỉ cái sau đáng thử lại. */
function isTemporary(status: number, body: string): boolean {
  if (status === 429 || status >= 500) return true
  return status === 403 && /"(userRateLimitExceeded|rateLimitExceeded)"/.test(body)
}

async function driveError(res: Response): Promise<DriveError> {
  const body = await res.text()
  return new DriveError(res.status, extractDriveErrorMessage(body), isTemporary(res.status, body))
}

const FOLDER_MIME = 'application/vnd.google-apps.folder'
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut'

/** Drive không phải lúc nào cũng nhận ra RAW/HEIC, khi đó chỉ còn đuôi file để biết. */
const UNREADABLE_EXT = /\.(heic|heif|cr2|cr3|nef|arw|raf|orf|rw2|dng)$/i

interface DriveEntry extends DriveFile {
  shortcutDetails?: { targetId: string; targetMimeType: string }
}

export interface FolderContents {
  images: DriveFile[]
  folders: { id: string; name: string }[]
  /** Số ảnh có thật nhưng trình duyệt không đọc được (HEIC, RAW...). */
  unreadable: number
}

export interface ListOptions {
  signal?: AbortSignal
  /** Thời gian chờ trước lần thử lại đầu tiên; các lần sau gấp đôi. */
  retryBaseMs?: number
}

/** Một trang danh sách file, có thử lại khi Drive quá tải hoặc rớt mạng. */
function fetchPage(
  params: URLSearchParams,
  auth: DriveAuth,
  { signal, retryBaseMs = 1000 }: ListOptions,
): Promise<{ nextPageToken?: string; files?: DriveEntry[] }> {
  return retryWithBackoff(
    () =>
      call(auth, async (token) => {
        const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
        try {
          const res = await fetch(`${API}?${params}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          })
          if (!res.ok) throw await driveError(res)
          return await res.json()
        } catch (err) {
          if (err instanceof DriveError) throw err
          throw new DriveError(0, `mất kết nối tới Drive (${String(err)})`, true)
        }
      }),
    5,
    retryBaseMs,
    (err) => err instanceof DriveError && err.temporary && !signal?.aborted,
  )
}

/**
 * Nội dung trực tiếp của một thư mục. Lấy ảnh, thư mục con và lối tắt trong
 * cùng một truy vấn để số lần gọi Drive chỉ bằng số thư mục.
 */
export async function listFolder(
  folderId: string,
  auth: DriveAuth,
  options: ListOptions = {},
): Promise<FolderContents> {
  const out: FolderContents = { images: [], folders: [], unreadable: 0 }
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q:
        `'${folderId}' in parents and trashed=false and (` +
        `mimeType contains 'image/' or mimeType='${FOLDER_MIME}' or ` +
        `mimeType='${SHORTCUT_MIME}' or mimeType='application/octet-stream')`,
      pageSize: '1000',
      fields:
        'nextPageToken,files(id,name,mimeType,modifiedTime,thumbnailLink,' +
        'shortcutDetails(targetId,targetMimeType))',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      orderBy: 'name',
    })
    if (pageToken) params.set('pageToken', pageToken)

    const body = await fetchPage(params, auth, options)

    for (const { shortcutDetails: target, ...entry } of body.files ?? []) {
      // Lối tắt: làm việc với thứ nó trỏ tới, giữ tên người dùng đang thấy.
      const file: DriveFile = target
        ? { ...entry, id: target.targetId, mimeType: target.targetMimeType, thumbnailLink: undefined }
        : entry

      if (file.mimeType === FOLDER_MIME) out.folders.push({ id: file.id, name: file.name })
      else if (SUPPORTED.has(file.mimeType)) out.images.push(file)
      else if (file.mimeType.startsWith('image/') || UNREADABLE_EXT.test(file.name)) out.unreadable++
    }
    pageToken = body.nextPageToken
  } while (pageToken)

  return out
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
  /** Đường dẫn tính từ từng thư mục trong `ancestors`, vì mỗi nơi nhìn vào một khác. */
  paths: Record<string, string>
}

/** Những điều cần báo ra ngoài trong lúc liệt kê mà không gắn với tấm ảnh nào. */
export interface ListReport {
  /** Đã mở xong một thư mục, kể cả khi nó rỗng. */
  onFolder?(path: string, visited: number): void
  onUnreadable?(count: number): void
  /** Một thư mục con không mở được. Các thư mục khác vẫn được quét tiếp. */
  onFolderError?(path: string, reason: string): void
}

/** Số thư mục mở cùng lúc. Cao hơn nữa thì Drive bắt đầu trả lỗi quá tải. */
const LIST_CONCURRENCY = 5

interface Node {
  id: string
  path: string
  ancestors: string[]
  paths: Record<string, string>
  listing?: Promise<{ ok: FolderContents } | { error: unknown }>
}

/**
 * Lỗi mà thư mục nào cũng sẽ gặp: không đăng nhập được, hoặc mất mạng hẳn sau
 * khi đã thử lại đủ số lần. Đi tiếp chỉ tốn thời gian chờ từng thư mục một.
 */
function isFatal(err: unknown): boolean {
  return !(err instanceof DriveError) || err.status === 401 || err.status === 0
}

/**
 * Liệt kê ảnh trong thư mục VÀ mọi thư mục con, sâu bao nhiêu tầng cũng được.
 *
 * Người dùng thường đứng ở thư mục sự kiện ngoài cùng, bên trong chia theo ngày
 * hay theo buổi. Chỉ quét đúng một tầng thì đứng ở ngoài sẽ không ra ảnh nào mà
 * cũng chẳng báo gì — trông hệt như extension hỏng.
 *
 * Mở trước vài thư mục cùng lúc cho nhanh, nhưng luôn trả kết quả theo đúng thứ
 * tự duyệt chiều rộng, nên hai lần quét cho ra cùng một kết quả.
 *
 * Chỉ ném lỗi khi chính thư mục gốc không mở được. Thư mục con hỏng thì báo qua
 * onFolderError rồi đi tiếp.
 */
export async function* listImagesDeep(
  rootId: string,
  auth: DriveAuth,
  report: ListReport = {},
  options: ListOptions = {},
): AsyncGenerator<FoundImage> {
  const { signal } = options
  // Lối tắt hoặc thư mục được chia sẻ chéo có thể tạo vòng lặp; đi hai lần vào
  // cùng một thư mục là quét lặp vô tận.
  const seen = new Set<string>([rootId])
  const queue: Node[] = [{ id: rootId, path: '', ancestors: [rootId], paths: { [rootId]: '' } }]
  let visited = 0

  // Bấm Dừng phải ăn ngay, kể cả khi đang chờ tới lượt thử lại.
  const stopped = new Promise<null>((resolve) => {
    signal?.addEventListener('abort', () => resolve(null), { once: true })
  })

  while (queue.length > 0) {
    if (signal?.aborted) return

    for (const node of queue.slice(0, LIST_CONCURRENCY)) {
      node.listing ??= listFolder(node.id, auth, options).then(
        (ok) => ({ ok }),
        (error: unknown) => ({ error }),
      )
    }

    const node = queue.shift()!
    const result = await Promise.race([node.listing!, stopped])
    if (result === null || signal?.aborted) return

    if ('error' in result) {
      if (node.id === rootId) throw result.error
      const reason = result.error instanceof Error ? result.error.message : String(result.error)
      report.onFolderError?.(node.path, reason)
      if (isFatal(result.error)) {
        for (const rest of queue) report.onFolderError?.(rest.path, reason)
        return
      }
      continue
    }

    const { images, folders, unreadable } = result.ok
    report.onFolder?.(node.path, ++visited)
    if (unreadable > 0) report.onUnreadable?.(unreadable)

    for (const sub of folders) {
      if (seen.has(sub.id)) continue
      seen.add(sub.id)
      const paths: Record<string, string> = { [sub.id]: '' }
      for (const id of node.ancestors) {
        paths[id] = node.paths[id] ? `${node.paths[id]}/${sub.name}` : sub.name
      }
      queue.push({ id: sub.id, path: paths[rootId]!, ancestors: [sub.id, ...node.ancestors], paths })
    }

    for (const file of images) {
      yield { file, ancestors: node.ancestors, path: node.path, paths: node.paths }
    }
  }
}

/**
 * Tải ảnh ở cỡ vừa để nhận diện. Ba tầng dự phòng vì thumbnailLink của Drive
 * hết hạn sau vài giờ và đôi khi bị chặn CORS.
 */
export async function fetchImageBlob(
  file: DriveFile,
  auth: DriveAuth,
  size: number,
): Promise<Blob> {
  const candidates = [
    resizeThumbnailLink(file.thumbnailLink, size),
    fallbackThumbnailUrl(file.id, size),
    originalMediaUrl(file.id),
  ].filter((u): u is string => u !== null)

  const problems: string[] = []
  for (const url of candidates) {
    const get = async (token?: string): Promise<Blob> => {
      // Không có timeout thì một request treo sẽ chiếm một luồng vĩnh viễn.
      // Sáu luồng cùng treo là cả mẻ quét đứng im ở 0 mà không báo lỗi gì.
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (!res.ok) throw new DriveError(res.status, `trả về ${res.status}`)
      return res.blob()
    }
    try {
      // Chỉ endpoint googleapis.com mới nhận Bearer token; hai cái kia dùng cookie.
      return await (url.startsWith(API) ? call(auth, get) : get())
    } catch (err) {
      if (err instanceof DriveError) {
        problems.push(`${new URL(url).hostname} trả về ${err.status}`)
        continue
      }
      const reason =
        err instanceof DOMException && err.name === 'TimeoutError'
          ? `quá ${FETCH_TIMEOUT_MS / 1000}s không phản hồi`
          : String(err)
      problems.push(`${new URL(url).hostname}: ${reason}`)
    }
  }
  throw new DriveError(0, `không tải được ${file.name} — ${problems.join('; ')}`)
}

/**
 * Chủ thư mục có thể tắt quyền tải xuống với người chỉ được xem. Khi đó vẫn xem
 * được ảnh nhỏ nhưng tải ảnh gốc thì bị 403, mà thông báo của Drive lúc ấy không
 * nói rõ là vì sao. Hỏi thẳng Drive để báo đúng nguyên nhân.
 */
async function downloadBlocked(fileId: string, token: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${API}/${fileId}?fields=capabilities(canDownload)&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } },
    )
    if (!res.ok) return false
    const body = (await res.json()) as { capabilities?: { canDownload?: boolean } }
    return body.capabilities?.canDownload === false
  } catch {
    return false
  }
}

/** Ảnh gốc, chỉ gọi khi người dùng bấm tải xuống. */
export function fetchOriginal(
  fileId: string,
  auth: DriveAuth,
  retryBaseMs = 1000,
): Promise<Blob> {
  return retryWithBackoff(
    () =>
      call(auth, async (token) => {
        let res: Response
        try {
          res = await fetch(originalMediaUrl(fileId), {
            headers: { Authorization: `Bearer ${token}` },
          })
        } catch (err) {
          throw new DriveError(0, `mất kết nối tới Drive (${String(err)})`, true)
        }
        if (res.ok) return res.blob()

        const err = await driveError(res)
        if (res.status === 403 && !err.temporary && (await downloadBlocked(fileId, token))) {
          throw new DriveError(
            403,
            'chủ thư mục đã tắt quyền tải xuống với người chỉ được xem. ' +
              'Nhờ chủ thư mục bật lại quyền tải, hoặc cấp quyền chỉnh sửa cho email của bạn.',
          )
        }
        throw err
      }),
    3,
    retryBaseMs,
    (err) => err instanceof DriveError && err.temporary,
  )
}
