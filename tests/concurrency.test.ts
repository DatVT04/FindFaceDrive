import { describe, it, expect, vi } from 'vitest'
import { mapWithLimit, retryWithBackoff } from '../src/shared/concurrency'

describe('mapWithLimit', () => {
  it('không bao giờ chạy quá số lượng cho phép cùng lúc', async () => {
    let running = 0
    let maxRunning = 0
    const items = [1, 2, 3, 4, 5, 6, 7, 8]

    await mapWithLimit(items, 3, async (n) => {
      running++
      maxRunning = Math.max(maxRunning, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return n * 2
    })

    expect(maxRunning).toBeLessThanOrEqual(3)
  })

  it('gọi callback đúng một lần cho mỗi phần tử', async () => {
    const seen: number[] = []
    await mapWithLimit([1, 2, 3], 2, async (n) => {
      seen.push(n)
    })
    expect(seen.sort()).toEqual([1, 2, 3])
  })

  it('một phần tử lỗi không làm dừng các phần tử còn lại', async () => {
    const done: number[] = []
    await mapWithLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('hỏng')
      done.push(n)
    })
    expect(done.sort()).toEqual([1, 3])
  })

  it('dừng sớm khi signal bị abort', async () => {
    const ac = new AbortController()
    const done: number[] = []
    await mapWithLimit(
      [1, 2, 3, 4, 5, 6],
      1,
      async (n) => {
        done.push(n)
        if (n === 2) ac.abort()
        await new Promise((r) => setTimeout(r, 1))
      },
      ac.signal,
    )
    expect(done.length).toBeLessThan(6)
  })
})

describe('retryWithBackoff', () => {
  it('trả kết quả ngay nếu lần đầu đã thành công', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    await expect(retryWithBackoff(fn, 3, 1)).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('thử lại rồi thành công', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('lần 1'))
      .mockRejectedValueOnce(new Error('lần 2'))
      .mockResolvedValue('ok')
    await expect(retryWithBackoff(fn, 5, 1)).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('ném lỗi cuối cùng sau khi hết số lần thử', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('luôn hỏng'))
    await expect(retryWithBackoff(fn, 3, 1)).rejects.toThrow('luôn hỏng')
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
