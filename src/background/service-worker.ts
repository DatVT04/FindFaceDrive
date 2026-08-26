type Message =
  | { type: 'getToken'; interactive: boolean }
  | { type: 'invalidateToken'; token: string }
  | { type: 'openPanel'; folderId: string }

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
  if (msg.type === 'getToken') {
    chrome.identity.getAuthToken({ interactive: msg.interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        sendResponse({ error: chrome.runtime.lastError?.message ?? 'Không lấy được token' })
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
