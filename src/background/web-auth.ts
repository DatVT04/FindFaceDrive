/**
 * Đăng nhập Google cho trình duyệt không phải Google Chrome (Brave, Edge, Cốc Cốc).
 *
 * chrome.identity.getAuthToken chỉ chạy trên Google Chrome: nó dùng tài khoản
 * đã đăng nhập vào chính trình duyệt. Brave giả lập hàm này bằng một trang web,
 * Google thấy yêu cầu từ client loại "Chrome Extension" mà không phải Chrome
 * gửi nên chặn với lỗi 400 invalid_request. Ở đây ta tự mở trang đăng nhập
 * bằng launchWebAuthFlow, dùng client loại "Ứng dụng web", trình duyệt nhân
 * Chromium nào cũng chạy được.
 *
 * Luồng "implicit" (response_type=token) vì extension không giữ được bí mật
 * client. Token sống một giờ; hết hạn thì xin lại im lặng (prompt=none), chỉ mở
 * cửa sổ khi Google bắt người dùng bấm.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
/** Xin token mới khi cái cũ còn dưới ngần này, để request đang chạy không hỏng giữa chừng. */
const EXPIRY_MARGIN_MS = 5 * 60_000

interface UaBrand {
  brand: string
}

/** Đúng Google Chrome (không phải Chromium khác) thì mới dùng getAuthToken được. */
export function isGoogleChrome(uaData: { brands?: UaBrand[] } | undefined): boolean {
  return !!uaData?.brands?.some((b) => b.brand === 'Google Chrome')
}

export function buildAuthUrl(clientId: string, redirectUri: string, scope: string, interactive: boolean): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'token',
    redirect_uri: redirectUri,
    scope,
    include_granted_scopes: 'true',
  })
  if (!interactive) params.set('prompt', 'none')
  return `${AUTH_URL}?${params}`
}

export type RedirectResult = { token: string; expiresIn: number } | { error: string }

/** Google trả token ở phần sau dấu # của địa chỉ chuyển hướng, lỗi có thể ở # hoặc ?. */
export function parseRedirect(redirect: string): RedirectResult {
  const url = new URL(redirect)
  const hash = new URLSearchParams(url.hash.slice(1))
  const error = hash.get('error') ?? url.searchParams.get('error')
  if (error) return { error }
  const token = hash.get('access_token')
  if (!token) return { error: 'Google không trả về token' }
  return { token, expiresIn: Number(hash.get('expires_in')) || 3600 }
}

interface StoredToken {
  token: string
  expiresAt: number
}

export interface WebAuthDeps {
  clientId: string
  redirectUri: string
  scope: string
  /** Mở trang đăng nhập, trả địa chỉ Google chuyển hướng về. */
  launch(url: string, interactive: boolean): Promise<string>
  /** Token giữ qua lúc service worker bị tắt (chrome.storage.session). */
  load(): Promise<unknown>
  save(value: StoredToken | null): Promise<void>
  now(): number
}

function isStored(v: unknown): v is StoredToken {
  return !!v && typeof (v as StoredToken).token === 'string' && typeof (v as StoredToken).expiresAt === 'number'
}

export function createWebAuth(deps: WebAuthDeps) {
  let pending: Promise<string> | null = null

  async function request(interactive: boolean): Promise<string> {
    const redirect = await deps.launch(buildAuthUrl(deps.clientId, deps.redirectUri, deps.scope, interactive), interactive)
    const result = parseRedirect(redirect)
    if ('error' in result) throw new Error(result.error)
    await deps.save({ token: result.token, expiresAt: deps.now() + result.expiresIn * 1000 })
    return result.token
  }

  async function fetchToken(interactive: boolean): Promise<string> {
    const stored = await deps.load()
    if (isStored(stored) && stored.expiresAt - deps.now() > EXPIRY_MARGIN_MS) return stored.token
    try {
      return await request(false)
    } catch (err) {
      if (!interactive) throw err
      return request(true)
    }
  }

  return {
    /** Nhiều nơi cùng xin một lúc thì gộp lại, để không mở nhiều cửa sổ đăng nhập. */
    getToken(interactive: boolean): Promise<string> {
      pending ??= fetchToken(interactive).finally(() => {
        pending = null
      })
      return pending
    },
    async invalidate(token: string): Promise<void> {
      const stored = await deps.load()
      if (isStored(stored) && stored.token === token) await deps.save(null)
    },
  }
}
