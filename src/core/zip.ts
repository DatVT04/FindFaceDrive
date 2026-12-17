import { zip, type AsyncZippable } from 'fflate'
import { fetchOriginal, type DriveAuth } from './drive-client'
import { mapWithLimit } from '../shared/concurrency'
import type { Match } from '../shared/types'

/**
 * Bỏ những ký tự Windows không cho đặt tên thư mục. Tên thư mục trên Drive
 * thoải mái hơn nhiều, mà một ký tự lạ là cả file ZIP không giải nén được.
 */
export function safeSegment(segment: string): string {
  return segment.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim()
}

/**
 * Đường dẫn của ảnh bên trong file ZIP. Quét cả thư mục con thì ảnh nhiều ngày
 * dồn về một chỗ, tên lại hay trùng nhau (DSC_0001.jpg ngày nào cũng có). Xếp
 * lại theo đúng thư mục trên Drive thì vừa hết trùng vừa biết tấm nào của buổi nào.
 */
export function zipPath(m: Pick<Match, 'name' | 'folderPath'>): string {
  // Tên file trên Drive có thể chứa ký tự Windows cấm (":" chẳng hạn), mà
  // một tấm như thế là cả lượt lưu vào máy hỏng theo.
  const file = safeSegment(m.name) || 'anh.jpg'
  if (!m.folderPath) return file
  const dir = m.folderPath.split('/').map(safeSegment).filter(Boolean).join('/')
  return dir ? `${dir}/${file}` : file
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

/** Đặt tên cho mọi ảnh trước khi tải: tải lại cùng lựa chọn thì ra đúng những tên cũ. */
function plan(matches: Match[]): { m: Match; path: string }[] {
  const used = new Set<string>()
  return matches.map((m) => {
    const path = uniqueName(zipPath(m), used)
    used.add(path)
    return { m, path }
  })
}

/** Tải từng ảnh gốc rồi giao cho `store`, tối đa vài tấm cùng lúc. */
async function fetchAll(
  items: { m: Match; path: string }[],
  auth: DriveAuth,
  store: (path: string, blob: Blob) => Promise<void>,
  onProgress: () => void,
): Promise<{ done: number; failed: number; firstError?: string }> {
  const result: { done: number; failed: number; firstError?: string } = { done: 0, failed: 0 }
  await mapWithLimit(items, 4, async ({ m, path }) => {
    try {
      await store(path, await fetchOriginal(m.fileId, auth))
      result.done++
    } catch (err) {
      result.failed++
      // Lỗi bị gom lại theo từng ảnh; không giữ lý do thì người dùng chỉ thấy
      // "không tải được" mà không biết phải sửa gì.
      result.firstError ??= err instanceof Error ? err.message : String(err)
      throw err
    } finally {
      onProgress()
    }
  })
  return result
}

function report(r: { done: number; failed: number; firstError?: string }, verb: string): void {
  if (r.done === 0) {
    throw new Error(`Không tải được ảnh nào trong số đã chọn. Lý do: ${r.firstError}`)
  }
  if (r.failed > 0) {
    throw new Error(
      `Đã ${verb} ${r.done} ảnh, ${r.failed} ảnh lỗi. Lý do: ${r.firstError}. ` +
        `Bấm tải lại để thử tiếp những tấm còn thiếu.`,
    )
  }
}

/**
 * Lưu ảnh gốc thẳng vào thư mục người dùng chọn trên máy, giữ nguyên các thư
 * mục con như trên Drive.
 *
 * Đóng ZIP thì phải giữ cả trăm ảnh gốc trong bộ nhớ cùng lúc: vài trăm tấm là
 * vài GB, trình duyệt hết bộ nhớ ("Array buffer allocation failed"), mà ZIP
 * cũng không chứa được quá 4 GB. Ghi từng tấm xuống đĩa thì bao nhiêu cũng được.
 *
 * Tấm trùng đường dẫn thì ghi đè, nên tải lại sau khi lỗi giữa chừng không sinh
 * ra bản sao.
 */
export async function saveToFolder(
  matches: Match[],
  auth: DriveAuth,
  root: FileSystemDirectoryHandle,
  folderName: string,
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const base = await root.getDirectoryHandle(folderName, { create: true })
  const items = plan(matches)
  let settled = 0

  const result = await fetchAll(
    items,
    auth,
    async (path, blob) => {
      const parts = path.split('/')
      const fileName = parts.pop()!
      let dir = base
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
      const file = await dir.getFileHandle(fileName, { create: true })
      // pipeTo tự đóng file khi xong; hỏng giữa chừng thì file dở bị bỏ đi.
      await blob.stream().pipeTo(await file.createWritable())
    },
    () => onProgress(++settled, items.length),
  )
  report(result, 'lưu')
}

/** Mỗi file ZIP chừng này ảnh: vài trăm MB, đủ nhẹ để trình duyệt không hết bộ nhớ. */
const ZIP_PART_SIZE = 30

/**
 * Dự phòng khi trình duyệt không cho chọn thư mục: tải thành các file ZIP nhỏ.
 * Dùng mức nén 0 vì JPEG đã nén sẵn — nén lại chỉ tốn thời gian mà gần như
 * không giảm được dung lượng.
 */
export async function downloadAsZip(
  matches: Match[],
  auth: DriveAuth,
  baseName: string,
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const items = plan(matches)
  const parts = Math.ceil(items.length / ZIP_PART_SIZE)
  const total = { done: 0, failed: 0, firstError: undefined as string | undefined }
  let settled = 0

  for (let i = 0; i < parts; i++) {
    const files: AsyncZippable = {}
    const r = await fetchAll(
      items.slice(i * ZIP_PART_SIZE, (i + 1) * ZIP_PART_SIZE),
      auth,
      async (path, blob) => {
        files[path] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
      },
      () => onProgress(++settled, items.length),
    )
    total.done += r.done
    total.failed += r.failed
    total.firstError ??= r.firstError
    if (r.done === 0) continue

    const zipped = await new Promise<Uint8Array>((resolve, reject) => {
      zip(files, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data)))
    })
    // fflate luôn cấp phát trên ArrayBuffer thường, nhưng kiểu trả về của nó là
    // ArrayBufferLike nên TypeScript vẫn tính cả khả năng SharedArrayBuffer —
    // thứ Blob không nhận. Khẳng định ở đây, không tốn thêm bản sao nào.
    const bytes = zipped as Uint8Array<ArrayBuffer>
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
    const suffix = parts > 1 ? ` - phần ${i + 1}` : ''
    // Nhiều phần thì hỏi nơi lưu từng phần sẽ rất phiền; để Chrome tự lưu.
    await chrome.downloads.download({ url, filename: `${baseName}${suffix}.zip`, saveAs: parts === 1 })
    // Chờ Chrome đọc xong blob trước khi thu hồi URL.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  report(total, 'tải')
}
