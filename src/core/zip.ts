import { zip, type AsyncZippable } from 'fflate'
import { fetchOriginal, type DriveAuth } from './drive-client'
import { mapWithLimit } from '../shared/concurrency'
import type { Match } from '../shared/types'

/**
 * Bỏ những ký tự Windows không cho đặt tên thư mục. Tên thư mục trên Drive
 * thoải mái hơn nhiều, mà một ký tự lạ là cả file ZIP không giải nén được.
 */
function safeSegment(segment: string): string {
  return segment.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim()
}

/**
 * Đường dẫn của ảnh bên trong file ZIP. Quét cả thư mục con thì ảnh nhiều ngày
 * dồn về một chỗ, tên lại hay trùng nhau (DSC_0001.jpg ngày nào cũng có). Xếp
 * lại theo đúng thư mục trên Drive thì vừa hết trùng vừa biết tấm nào của buổi nào.
 */
export function zipPath(m: Pick<Match, 'name' | 'folderPath'>): string {
  if (!m.folderPath) return m.name
  const dir = m.folderPath.split('/').map(safeSegment).filter(Boolean).join('/')
  return dir ? `${dir}/${m.name}` : m.name
}

/** Thêm hậu tố (2), (3)... vì Drive cho trùng tên trong cùng folder, ZIP thì không. */
function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) return name
  // Chỉ tìm phần mở rộng trong tên file, không tính dấu chấm nằm ở tên thư mục.
  const slash = name.lastIndexOf('/')
  const dotInBase = name.slice(slash + 1).lastIndexOf('.')
  const dot = dotInBase === -1 ? -1 : slash + 1 + dotInBase
  const stem = dot === -1 ? name : name.slice(0, dot)
  const ext = dot === -1 ? '' : name.slice(dot)
  let n = 2
  let candidate = `${stem} (${n})${ext}`
  while (used.has(candidate)) {
    n++
    candidate = `${stem} (${n})${ext}`
  }
  return candidate
}

/**
 * Tải ảnh gốc của các ảnh đã chọn rồi đóng thành một file ZIP.
 * Dùng mức nén 0 vì JPEG đã nén sẵn — nén lại chỉ tốn thời gian mà gần như
 * không giảm được dung lượng.
 */
export async function downloadAsZip(
  matches: Match[],
  auth: DriveAuth,
  zipName: string,
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const files: AsyncZippable = {}
  const used = new Set<string>()
  let done = 0
  let failed = 0
  // Lỗi bị gom lại theo từng ảnh; không giữ lý do thì người dùng chỉ thấy
  // "không tải được" mà không biết phải sửa gì.
  let firstError: string | undefined

  await mapWithLimit(matches, 4, async (m) => {
    try {
      const blob = await fetchOriginal(m.fileId, auth)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const name = uniqueName(zipPath(m), used)
      used.add(name)
      files[name] = [bytes, { level: 0 }]
      done++
    } catch (err) {
      failed++
      firstError ??= err instanceof Error ? err.message : String(err)
      throw err
    } finally {
      onProgress(done + failed, matches.length)
    }
  })

  if (done === 0) {
    throw new Error(`Không tải được ảnh nào trong số đã chọn. Lý do: ${firstError}`)
  }

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data)))
  })

  // fflate luôn cấp phát trên ArrayBuffer thường, nhưng kiểu trả về của nó là
  // ArrayBufferLike nên TypeScript vẫn tính cả khả năng SharedArrayBuffer —
  // thứ Blob không nhận. Khẳng định ở đây, không tốn thêm bản sao nào.
  const bytes = zipped as Uint8Array<ArrayBuffer>
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  await chrome.downloads.download({ url, filename: zipName, saveAs: true })
  // Chờ Chrome đọc xong blob trước khi thu hồi URL.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)

  if (failed > 0) {
    throw new Error(
      `Đã tải ${done} ảnh, ${failed} ảnh lỗi và không có trong file ZIP. Lý do: ${firstError}`,
    )
  }
}
