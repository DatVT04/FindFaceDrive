import { DriveError } from './drive-client'

let cached: string | null = null

function ask<T>(msg: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message))
      else if (res?.error) reject(new Error(res.error))
      else resolve(res as T)
    })
  })
}

export async function getToken(interactive = true): Promise<string> {
  if (cached) return cached
  const { token } = await ask<{ token: string }>({ type: 'getToken', interactive })
  cached = token
  return token
}

let refreshing: Promise<string> | null = null

/**
 * Gọi khi Drive trả 401: bỏ token hỏng rồi xin cái mới.
 *
 * Nhiều request chạy song song sẽ cùng nhận 401 một lúc. Phải gộp chúng vào một
 * lần xin duy nhất, và không được vứt nhầm token mới mà request khác vừa xin về.
 */
export async function refreshToken(bad: string): Promise<string> {
  if (cached && cached !== bad) return cached

  refreshing ??= (async () => {
    try {
      await ask({ type: 'invalidateToken', token: bad })
      cached = null
      return await getToken(true)
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** Bọc một lời gọi Drive: gặp 401 thì làm mới token và thử lại đúng một lần. */
export async function withToken<T>(fn: (token: string) => Promise<T>): Promise<T> {
  const token = await getToken()
  try {
    return await fn(token)
  } catch (err) {
    // Xét mã lỗi chứ không dò chữ "401" trong thông báo: thông báo có kèm tên
    // file, mà IMG_4401.jpg thì chẳng liên quan gì tới đăng nhập.
    if (err instanceof DriveError && err.status === 401) {
      return fn(await refreshToken(token))
    }
    throw err
  }
}
