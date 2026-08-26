import { explainAuthError } from './auth-errors'
type Message =
  | { type: 'getToken'; interactive: boolean }
  | { type: 'invalidateToken'; token: string }
  | { type: 'openPanel'; folderId: string }

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
  if (msg.type === 'getToken') {
    // Build bỏ khối oauth2 khi chưa có Client ID, để extension vẫn nạp được
    // (phải nạp mới lấy được ID đem đi tạo Client ID). Bắt trường hợp đó ở đây
    // để báo đúng việc cần làm, thay vì để Chrome trả một lỗi khó hiểu.
    const oauth = (chrome.runtime.getManifest() as { oauth2?: { client_id?: string } }).oauth2
    if (!oauth?.client_id) {
      sendResponse({
        error:
          'Chưa cấu hình OAuth Client ID. Làm theo docs/setup-oauth.md: ' +
          'tạo Client ID với Item ID là ' +
          chrome.runtime.id +
          ', đặt vào .env.local, chạy npm run build rồi tải lại extension.',
      })
      return true
    }

    chrome.identity.getAuthToken({ interactive: msg.interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        const raw = chrome.runtime.lastError?.message ?? 'Không lấy được token'
        sendResponse({ error: explainAuthError(raw, chrome.runtime.id) })
      } else {
        sendResponse({ token })
      }
    })
    return true // giữ kênh mở cho phản hồi bất đồng bộ
  }

  if (msg.type === 'invalidateToken') {
    chrome.identity.removeCachedAuthToken({ token: msg.token }, () => sendResponse({ ok: true }))
    return true
  }

  if (msg.type === 'openPanel') {
    // Side panel không nhận tham số trực tiếp, nên truyền folderId qua storage
    // phiên — nó tự đọc lại lúc khởi động.
    void chrome.storage.session.set({ activeFolderId: msg.folderId })
    if (sender.tab?.windowId !== undefined) {
      void chrome.sidePanel.open({ windowId: sender.tab.windowId })
    }
    sendResponse({ ok: true })
    return true
  }

  return false
})

chrome.action.onClicked.addListener((tab) => {
  if (tab.windowId !== undefined) void chrome.sidePanel.open({ windowId: tab.windowId })
})
