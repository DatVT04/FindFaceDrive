import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

let issued = 0
let invalidated: string[] = []

beforeEach(() => {
  vi.resetModules()
  issued = 0
  invalidated = []
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage(msg: { type: string; token?: string }, reply: (r: unknown) => void) {
        setTimeout(() => {
          if (msg.type === 'getToken') return reply({ token: `T${++issued}` })
          invalidated.push(msg.token!)
          reply({ ok: true })
        }, 1)
      },
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

async function load() {
  const { withToken } = await import('../src/core/auth')
  const { DriveError } = await import('../src/core/drive-client')
  return { withToken, DriveError }
}

describe('withToken', () => {
  it('nhiều request cùng gặp 401 chỉ xin token mới đúng một lần', async () => {
    const { withToken, DriveError } = await load()
    const run = (ms: number) =>
      withToken(async (t) => {
        await new Promise((r) => setTimeout(r, ms))
        if (t === 'T1') throw new DriveError(401, 'hết hạn')
        return t
      })
    await withToken(async (t) => t)

    // 1ms và 2ms rơi vào lúc đang xin; 30ms tới muộn, khi token mới đã về.
    expect(await Promise.all([run(1), run(2), run(30)])).toEqual(['T2', 'T2', 'T2'])
    expect(invalidated).toEqual(['T1'])
  })

  it('tên file có số 401 không bị hiểu nhầm là hết hạn đăng nhập', async () => {
    const { withToken, DriveError } = await load()
    await expect(
      withToken(async () => {
        throw new DriveError(0, 'không tải được IMG_4401.jpg')
      }),
    ).rejects.toThrow('IMG_4401')
    expect(invalidated).toEqual([])
  })

  it('token mới vẫn bị từ chối thì ném lỗi, không lặp mãi', async () => {
    const { withToken, DriveError } = await load()
    const fn = vi.fn(async () => {
      throw new DriveError(401, 'hết hạn')
    })
    await expect(withToken(fn)).rejects.toThrow('401')
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
