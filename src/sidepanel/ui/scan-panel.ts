import type { ScanProgress } from '../../core/scanner'

export interface ScanPanel {
  onScan(handler: () => void): void
  onStop(handler: () => void): void
  setFolderLabel(text: string): void
  setBusy(busy: boolean): void
  /** Thư mục đang mở đã có dữ liệu quét hay chưa — nút quét đổi vai theo đó. */
  setHasData(has: boolean): void
  update(p: ScanProgress): void
  resetProgress(): void
}

export function createScanPanel(root: Document): ScanPanel {
  const scanBtn = root.getElementById('scan-btn') as HTMLButtonElement
  const stopBtn = root.getElementById('stop-btn') as HTMLButtonElement
  const box = root.getElementById('scan-progress') as HTMLElement
  const fill = root.getElementById('scan-bar-fill') as HTMLElement
  const status = root.getElementById('scan-status') as HTMLElement
  const label = root.getElementById('folder-label') as HTMLElement
  const hint = root.getElementById('empty-hint') as HTMLElement

  /** Lời dẫn chỉ có nghĩa khi chưa có gì để xem. */
  function showBox(visible: boolean): void {
    box.hidden = !visible
    hint.hidden = visible
  }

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

    setBusy(busy) {
      scanBtn.disabled = busy
      stopBtn.hidden = !busy
      box.classList.toggle('is-busy', busy)
      if (busy) showBox(true)
    },

    setHasData(has) {
      // Đã quét rồi thì nút lùi về vai phụ: bấm lần nữa chỉ quét những ảnh
      // mới thêm, không phải việc chính của màn hình nữa.
      scanBtn.textContent = has ? 'Quét ảnh mới' : 'Quét thư mục'
      scanBtn.title = has ? 'Chỉ quét những ảnh chưa quét lần trước' : ''
      scanBtn.classList.toggle('accent', !has)
      scanBtn.classList.toggle('ghost', has)
    },

    resetProgress() {
      showBox(false)
      box.classList.remove('has-failed')
      fill.style.width = '0'
      status.textContent = ''
    },

    update(p) {
      showBox(true)
      box.classList.toggle('has-failed', p.failed > 0)

      // Lúc còn đang liệt kê, total vẫn đang tăng nên tỉ lệ phần trăm là vô
      // nghĩa; cho thanh chạy không xác định thay vì nhảy lung tung.
      if (p.listing) {
        fill.style.width = '100%'
        if (p.folders === 0) {
          status.textContent = 'Đang mở thư mục trên Drive...'
          return
        }
        const where = p.currentFolder ? ` — ${p.currentFolder}` : ''
        status.textContent =
          `Đang tìm ảnh trong ${p.folders} thư mục${where}... ` +
          `thấy ${p.total + p.skipped} ảnh`
        return
      }

      const pct = p.total === 0 ? 100 : Math.round(((p.done + p.failed) * 100) / p.total)
      fill.style.width = `${pct}%`

      const parts = [`${p.done + p.failed}/${p.total} ảnh`]
      if (p.folders > 1) parts.push(`${p.folders} thư mục`)
      if (p.skipped > 0) parts.push(`${p.skipped} đã quét trước đó`)
      if (p.failed > 0) parts.push(`${p.failed} lỗi`)
      // Một con số lỗi trần trụi không giúp sửa được gì; kèm luôn lý do đầu tiên.
      if (p.firstError) parts.push(`\nLỗi đầu tiên: ${p.firstError}`)
      status.textContent = parts.join(' · ')
    },
  }
}
