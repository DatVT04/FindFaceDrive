import { describe, it, expect, vi } from 'vitest'
import { createScanQueue } from '../src/core/scan-queue'

/** Lượt quét giả: chạy tới khi test cho phép xong. */
function setup() {
  const started: string[] = []
  const finish = new Map<string, (err?: Error) => void>()
  const signals = new Map<string, AbortSignal>()
  const onChange = vi.fn()
  const queue = createScanQueue((id, signal) => {
    started.push(id)
    signals.set(id, signal)
    return new Promise((resolve, reject) => finish.set(id, (e) => (e ? reject(e) : resolve())))
  }, onChange)
  const done = async (id: string, err?: Error) => {
    finish.get(id)!(err)
    await new Promise((r) => setTimeout(r, 0))
  }
  return { queue, started, signals, done, onChange }
}

describe('createScanQueue', () => {
  it('quét lần lượt, thư mục sau chờ thư mục trước', async () => {
    const { queue, started, done } = setup()
    queue.enqueue('A')
    queue.enqueue('B')
    expect(started).toEqual(['A'])
    expect(queue.isWaiting('B')).toBe(true)

    await done('A')
    expect(started).toEqual(['A', 'B'])
    expect(queue.running()).toBe('B')

    await done('B')
    expect(queue.running()).toBeNull()
  })

  it('thả ảnh nhiều lần không xếp trùng một thư mục', async () => {
    const { queue, started, done } = setup()
    for (const id of ['A', 'A', 'B', 'B', 'A']) queue.enqueue(id)
    await done('A')
    await done('B')
    expect(started).toEqual(['A', 'B'])
  })

  it('bấm Dừng chỉ dừng lượt đang chạy', async () => {
    const { queue, started, signals, done } = setup()
    queue.enqueue('A')
    queue.enqueue('B')
    queue.stop()
    expect(signals.get('A')!.aborted).toBe(true)
    await done('A')
    expect(started).toEqual(['A', 'B'])
    expect(signals.get('B')!.aborted).toBe(false)
  })

  it('vừa bấm Dừng mà thả ảnh lại thì được quét lại', async () => {
    const { queue, started, done } = setup()
    queue.enqueue('A')
    queue.stop()
    queue.enqueue('A')
    await done('A')
    expect(started).toEqual(['A', 'A'])
  })

  it('một lượt hỏng không làm kẹt thư mục đang chờ', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { queue, started, done, onChange } = setup()
    queue.enqueue('A')
    queue.enqueue('B')
    await done('A', new Error('hỏng'))
    expect(started).toEqual(['A', 'B'])
    onChange.mockClear()
    await done('B')
    expect(onChange).toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
