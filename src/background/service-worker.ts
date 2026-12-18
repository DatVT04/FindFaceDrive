import { explainAuthError } from './auth-errors'
import { createWebAuth, isGoogleChrome } from './web-auth'

/** Client "Ứng dụng web" cho Brave/Edge/Cốc Cốc; build chèn từ .env.local, rỗng nếu chưa có. */
declare const __WEB_CLIENT_ID__: string

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const TOKEN_KEY = 'webAuthToken'

const onGoogleChrome = isGoogleChrome((navigator as { userAgentData?: { brands?: { brand: string }[] } }).userAgentData)

const webAuth = createWebAuth({
  clientId: __WEB_CLIENT_ID__,
  redirectUri: chrome.identity.getRedirectURL(),
  scope: SCOPE,
  launch: (url, interactive) =>
    chrome.identity.launchWebAuthFlow({ url, interactive }).then((redirect) => {
      if (!redirect) throw new Error('Google không trả về địa chỉ chuyển hướng')
      return redirect
    }),
  load: async () => (await chrome.storage.session.get(TOKEN_KEY))[TOKEN_KEY],
  save: async (value) => {
    if (value) await chrome.storage.session.set({ [TOKEN_KEY]: value })
    else await chrome.storage.session.remove(TOKEN_KEY)
  },
  now: () => Date.now(),
})

/** Brave, Edge, Cốc Cốc: đăng nhập qua trang web của Google thay cho getAuthToken. */
function getWebToken(interactive: boolean, sendResponse: (r: unknown) => void): void {
  if (!__WEB_CLIENT_ID__) {
    sendResponse({
      error:
        'Bản này chỉ đăng nhập được trên Google Chrome. Hãy mở FindFaceDrive bằng Google Chrome, ' +
        'hoặc báo người gửi extension cấu hình thêm OAuth client loại Ứng dụng web.',
    })
    return
  }
  webAuth.getToken(interactive).then(
    (token) => sendResponse({ token }),
    (err: unknown) => sendResponse({ error: explainAuthError(String(err instanceof Error ? err.message : err), chrome.runtime.id) }),
  )
}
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

    if (!onGoogleChrome) {
      getWebToken(msg.interactive, sendResponse)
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
    if (!onGoogleChrome) {
      void webAuth.invalidate(msg.token).then(() => sendResponse({ ok: true }))
      return true
    }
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
