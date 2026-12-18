import { describe, expect, it } from 'vitest'
import { buildAuthUrl, createWebAuth, isGoogleChrome, parseRedirect, type WebAuthDeps } from '../src/background/web-auth'

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'

describe('isGoogleChrome', () => {
  it('chỉ nhận Google Chrome thật, không nhận Brave/Edge/Cốc Cốc', () => {
    const ua = (...brands: string[]) => ({ brands: brands.map((brand) => ({ brand, version: '1' })) })
    expect(isGoogleChrome(ua('Chromium', 'Google Chrome', 'Not.A/Brand'))).toBe(true)
    expect(isGoogleChrome(ua('Chromium', 'Brave', 'Not.A/Brand'))).toBe(false)
    expect(isGoogleChrome(ua('Chromium', 'Microsoft Edge'))).toBe(false)
    expect(isGoogleChrome(ua('Chromium', 'CocCoc'))).toBe(false)
    expect(isGoogleChrome(undefined)).toBe(false)
  })
})

describe('buildAuthUrl', () => {
  it('xin token trực tiếp, im lặng thì thêm prompt=none', () => {
    const url = new URL(buildAuthUrl('cid.apps', 'https://abc.chromiumapp.org/', SCOPE, false))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('client_id')).toBe('cid.apps')
    expect(url.searchParams.get('response_type')).toBe('token')
    expect(url.searchParams.get('redirect_uri')).toBe('https://abc.chromiumapp.org/')
    expect(url.searchParams.get('scope')).toBe(SCOPE)
    expect(url.searchParams.get('prompt')).toBe('none')
    expect(new URL(buildAuthUrl('c', 'r', SCOPE, true)).searchParams.has('prompt')).toBe(false)
  })
})

describe('parseRedirect', () => {
  it('đọc token và hạn dùng từ phần sau dấu #', () => {
    expect(parseRedirect('https://abc.chromiumapp.org/#access_token=ya29.x&token_type=Bearer&expires_in=3599')).toEqual({
      token: 'ya29.x',
      expiresIn: 3599,
    })
  })

  it('trả lỗi Google gửi về', () => {
    expect(parseRedirect('https://abc.chromiumapp.org/#error=access_denied')).toEqual({ error: 'access_denied' })
    expect(parseRedirect('https://abc.chromiumapp.org/?error=interaction_required')).toEqual({ error: 'interaction_required' })
    expect(parseRedirect('https://abc.chromiumapp.org/')).toEqual({ error: 'Google không trả về token' })
  })
})

function fakeDeps(responses: (string | Error)[]) {
  const calls: { url: string; interactive: boolean }[] = []
  let stored: unknown = undefined
  let now = 1_000_000
  const deps: WebAuthDeps = {
    clientId: 'cid',
    redirectUri: 'https://abc.chromiumapp.org/',
    scope: SCOPE,
    launch: async (url, interactive) => {
      calls.push({ url, interactive })
      const next = responses.shift()
      if (next === undefined) throw new Error('không còn phản hồi giả')
      if (next instanceof Error) throw next
      return next
    },
    load: async () => stored,
    save: async (v) => {
      stored = v
    },
    now: () => now,
  }
  return { deps, calls, advance: (ms: number) => (now += ms) }
}

const ok = (token: string) => `https://abc.chromiumapp.org/#access_token=${token}&expires_in=3600`

describe('createWebAuth', () => {
  it('thử im lặng trước, được thì không mở cửa sổ', async () => {
    const { deps, calls } = fakeDeps([ok('T1')])
    expect(await createWebAuth(deps).getToken(true)).toBe('T1')
    expect(calls.map((c) => c.interactive)).toEqual([false])
  })

  it('im lặng không được thì mở cửa sổ đăng nhập', async () => {
    const { deps, calls } = fakeDeps([new Error('User interaction required.'), ok('T2')])
    expect(await createWebAuth(deps).getToken(true)).toBe('T2')
    expect(calls.map((c) => c.interactive)).toEqual([false, true])
  })

  it('không được mở cửa sổ thì báo lỗi luôn', async () => {
    const { deps, calls } = fakeDeps(['https://abc.chromiumapp.org/#error=interaction_required'])
    await expect(createWebAuth(deps).getToken(false)).rejects.toThrow('interaction_required')
    expect(calls).toHaveLength(1)
  })

  it('dùng lại token còn hạn, gần hết hạn thì xin cái mới', async () => {
    const { deps, calls, advance } = fakeDeps([ok('T1'), ok('T2')])
    const auth = createWebAuth(deps)
    expect(await auth.getToken(true)).toBe('T1')
    advance(30 * 60_000)
    expect(await auth.getToken(true)).toBe('T1')
    advance(29 * 60_000)
    expect(await auth.getToken(true)).toBe('T2')
    expect(calls).toHaveLength(2)
  })

  it('bỏ token hỏng thì lần sau xin lại', async () => {
    const { deps } = fakeDeps([ok('T1'), ok('T2')])
    const auth = createWebAuth(deps)
    expect(await auth.getToken(true)).toBe('T1')
    await auth.invalidate('T1')
    expect(await auth.getToken(true)).toBe('T2')
  })

  it('nhiều lời xin cùng lúc chỉ mở một lần', async () => {
    const { deps, calls } = fakeDeps([ok('T1')])
    const auth = createWebAuth(deps)
    expect(await Promise.all([auth.getToken(true), auth.getToken(true), auth.getToken(true)])).toEqual(['T1', 'T1', 'T1'])
    expect(calls).toHaveLength(1)
  })

  it('lỗi do người dùng đóng cửa sổ thì không thử lại', async () => {
    const { deps, calls } = fakeDeps([new Error('User interaction required.'), new Error('The user did not approve access.')])
    await expect(createWebAuth(deps).getToken(true)).rejects.toThrow('did not approve')
    expect(calls).toHaveLength(2)
  })
})
