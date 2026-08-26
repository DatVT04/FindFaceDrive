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

/** Gọi khi Drive trả 401: bỏ token hỏng rồi xin cái mới. */
export async function refreshToken(): Promise<string> {
  if (cached) {
    await ask({ type: 'invalidateToken', token: cached })
    cached = null
  }
  return getToken(true)
}

/** Bọc một lời gọi Drive: gặp 401 thì làm mới token và thử lại đúng một lần. */
export async function withToken<T>(fn: (token: string) => Promise<T>): Promise<T> {
  const token = await getToken()
  try {
    return await fn(token)
  } catch (err) {
    if (err instanceof Error && err.message.includes('401')) {
      return fn(await refreshToken())
    }
    throw err
  }
}
