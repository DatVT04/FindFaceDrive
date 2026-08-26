import { parseFolderId } from './folder-id'
import { createPreviewOverlay, type PreviewData, type PreviewOverlay } from './preview-overlay'

const BUTTON_ID = 'ffd-open-panel'

function ensureButton(folderId: string): void {
  let btn = document.getElementById(BUTTON_ID) as HTMLButtonElement | null

  if (!btn) {
    btn = document.createElement('button')
    btn.id = BUTTON_ID
    btn.textContent = '🔍 Tìm ảnh khách'
    btn.style.cssText = [
      'position:fixed',
      'right:20px',
      'bottom:20px',
      'z-index:9999',
      'padding:12px 18px',
      'border:none',
      'border-radius:24px',
      'background:#1a73e8',
      'color:#fff',
      'font:500 14px system-ui,sans-serif',
      'cursor:pointer',
      'box-shadow:0 2px 8px rgba(0,0,0,.3)',
    ].join(';')
    document.body.appendChild(btn)
  }

  btn.onclick = () => {
    chrome.runtime.sendMessage({ type: 'openPanel', folderId })
  }
}

function removeButton(): void {
  document.getElementById(BUTTON_ID)?.remove()
}

function sync(): void {
  const folderId = parseFolderId(location.href)
  if (folderId) ensureButton(folderId)
  else removeButton()
}

// --- Lớp xem ảnh to ------------------------------------------------------

// Dựng khi cần dùng lần đầu: người chỉ quét folder mà không xem ảnh nào thì
// không phải gánh thêm DOM và trình nghe bàn phím.
let overlay: PreviewOverlay | null = null

function getOverlay(): PreviewOverlay {
  overlay ??= createPreviewOverlay(document, {
    onNav: (delta) => chrome.runtime.sendMessage({ type: 'previewNav', delta }),
    onToggleSelect: () => chrome.runtime.sendMessage({ type: 'previewToggle' }),
    onClose: () => {
      overlay?.close()
      chrome.runtime.sendMessage({ type: 'previewClosed' })
    },
  })
  return overlay
}

chrome.runtime.onMessage.addListener((msg: { type: string; data?: PreviewData }) => {
  if (msg.type === 'showPreview' && msg.data) getOverlay().show(msg.data)
  else if (msg.type === 'closePreview') overlay?.close()
})

// Drive điều hướng bằng History API, không phát sự kiện nào tiện dùng, nên
// so URL định kỳ là cách đơn giản và bền nhất trước các thay đổi giao diện.
let lastUrl = ''
setInterval(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href
    sync()
  }
}, 500)

sync()
