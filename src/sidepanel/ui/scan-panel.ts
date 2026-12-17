import type { ScanProgress } from '../../core/scanner'

/** Mọi thứ phần đầu bảng cần biết để vẽ, gom một chỗ để không lệch nhau. */
export interface ScanView {
  hasFolder: boolean
  /** Thư mục đang mở đã có dữ liệu quét hay chưa. */
  hasData: boolean
  /** Tình trạng quét của chính thư mục đang mở. */
  state: 'idle' | 'running' | 'waiting'
  /** Lượt quét đang chạy hoặc gần nhất của thư mục đang mở. */
  progress?: ScanProgress
  /** Lượt gần nhất bị bấm Dừng nên có thể còn thiếu ảnh. */
  stopped?: boolean
  /** Lượt quét đang chạy ở một thư mục KHÁC. */
  other?: { label: string; progress?: ScanProgress }
}

export interface ScanPanel {
  onScan(handler: () => void): void
  onStop(handler: () => void): void
  setFolderLabel(text: string): void
  render(view: ScanView): void
}

/** Nêu tên vài thư mục đầu là đủ để biết đi kiểm tra ở đâu. */
const MAX_NAMED_FOLDERS = 3

/** Nội dung dòng trạng thái. Tách riêng để kiểm thử được mà không cần trình duyệt. */
export function scanStatusText(p: ScanProgress): string {
  if (p.listing) {
    if (p.visited === 0) return 'Đang mở thư mục trên Drive...'
    const where = p.currentFolder ? ` — ${p.currentFolder}` : ''
    return (
      `Đang tìm ảnh, đã mở ${p.visited} thư mục${where}... ` + `thấy ${p.total + p.skipped} ảnh`
    )
  }

  // Phần lớn lượt quét lại không có gì mới; "0/0 ảnh" đọc lên như bị hỏng.
  const parts = [
    p.total > 0
      ? `${p.done + p.failed}/${p.total} ảnh`
      : p.skipped > 0
        ? 'Không có ảnh mới'
        : 'Không thấy ảnh nào',
  ]
  if (p.folders > 1) parts.push(`${p.folders} thư mục`)
  if (p.skipped > 0) parts.push(`${p.skipped} đã quét trước đó`)
  if (p.failed > 0) parts.push(`${p.failed} lỗi`)
  const lines = [parts.join(' · ')]

  if (p.unreadable > 0) {
    lines.push(`Bỏ qua ${p.unreadable} ảnh Chrome không đọc được (HEIC, RAW...).`)
  }
  if (p.failedFolders.length > 0) {
    const names = p.failedFolders.slice(0, MAX_NAMED_FOLDERS).map((f) => f.path).join(', ')
    const more = p.failedFolders.length > MAX_NAMED_FOLDERS ? ', ...' : ''
    lines.push(
      `${p.failedFolders.length} thư mục chưa mở được: ${names}${more}. ` +
        `Bấm quét lại để thử tiếp.\nLý do: ${p.failedFolders[0]!.reason}`,
    )
  }
  // Một con số lỗi trần trụi không giúp sửa được gì; kèm luôn lý do đầu tiên.
  if (p.firstError) lines.push(`Lỗi đầu tiên: ${p.firstError}`)
  return lines.join('\n')
}

/** Toàn bộ chữ ở dòng trạng thái. Rỗng nghĩa là không có gì để nói. */
export function scanViewText(v: ScanView): string {
  const lines: string[] = []

  if (v.state === 'running') {
    return v.progress ? scanStatusText(v.progress) : 'Đang chuẩn bị quét...'
  }
  if (v.state === 'waiting') {
    lines.push('Thư mục này đang chờ tới lượt quét.')
  } else if (v.progress) {
    if (v.stopped) lines.push('Đã dừng giữa chừng, có thể còn thiếu ảnh.')
    lines.push(scanStatusText(v.progress))
  }
  if (v.other) {
    // Chỉ dòng đầu: chi tiết lỗi của thư mục kia để dành khi mở nó ra.
    const what = v.other.progress ? scanStatusText(v.other.progress).split('\n')[0] : 'đang chuẩn bị'
    lines.push(`Đang quét thư mục "${v.other.label}": ${what}`)
  }
  return lines.join('\n')
}

function percent(p: ScanProgress | undefined): number {
  // Lúc còn đang liệt kê, total vẫn đang tăng nên tỉ lệ phần trăm là vô nghĩa;
  // cho thanh chạy không xác định thay vì nhảy lung tung.
  if (!p || p.listing || p.total === 0) return 100
  return Math.round(((p.done + p.failed) * 100) / p.total)
}

export function createScanPanel(root: Document): ScanPanel {
  const scanBtn = root.getElementById('scan-btn') as HTMLButtonElement
  const stopBtn = root.getElementById('stop-btn') as HTMLButtonElement
  const box = root.getElementById('scan-progress') as HTMLElement
  const fill = root.getElementById('scan-bar-fill') as HTMLElement
  const status = root.getElementById('scan-status') as HTMLElement
  const label = root.getElementById('folder-label') as HTMLElement
  const hintNoFolder = root.getElementById('hint-no-folder') as HTMLElement
  const hintNotScanned = root.getElementById('hint-not-scanned') as HTMLElement

  return {
    onScan(handler) {
      scanBtn.addEventListener('click', handler)
    },
    onStop(handler) {
      stopBtn.addEventListener('click', handler)
    },

    setFolderLabel(text) {
      label.textContent = text
    },

    render(v) {
      const text = scanViewText(v)
      const busy = v.state === 'running' || v.other !== undefined
      const p = v.state === 'running' ? v.progress : (v.other?.progress ?? v.progress)

      box.hidden = text === ''
      status.textContent = text
      fill.style.width = `${percent(p)}%`
      box.classList.toggle('is-busy', busy)
      box.classList.toggle(
        'has-failed',
        v.stopped === true ||
          (v.progress !== undefined && (v.progress.failed > 0 || v.progress.failedFolders.length > 0)),
      )

      // Lời dẫn chỉ có nghĩa khi chưa có gì để xem.
      hintNoFolder.hidden = v.hasFolder
      hintNotScanned.hidden = !v.hasFolder || v.hasData || v.state !== 'idle' || v.progress !== undefined

      stopBtn.hidden = !busy
      scanBtn.disabled = v.state !== 'idle'
      // Đã quét rồi thì nút lùi về vai phụ: bấm lần nữa chỉ quét những ảnh
      // mới thêm, không phải việc chính của màn hình nữa.
      scanBtn.textContent = v.hasData ? 'Quét ảnh mới' : 'Quét thư mục'
      scanBtn.title = v.hasData ? 'Chỉ quét những ảnh chưa quét lần trước' : ''
      scanBtn.classList.toggle('accent', !v.hasData)
      scanBtn.classList.toggle('ghost', v.hasData)
    },
  }
}
