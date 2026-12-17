/**
 * Chạy `fn` trên từng phần tử, tối đa `limit` phần tử cùng lúc.
 * Lỗi ở một phần tử được nuốt (đã ghi nhận ở tầng gọi) để mẻ quét không bị dừng.
 */
export async function mapWithLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<unknown>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0

  async function worker(): Promise<void> {
    while (true) {
      if (signal?.aborted) return
      const i = next++
      if (i >= items.length) return
      try {
        await fn(items[i]!, i)
      } catch {
        // Bỏ qua: tầng gọi tự đếm lỗi qua callback của nó.
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker)
  await Promise.all(workers)
}

/**
 * Thử lại với thời gian chờ tăng gấp đôi mỗi lần: baseMs, 2x, 4x, ...
 * `shouldRetry` trả false thì ném ngay: có những lỗi chờ bao lâu cũng vậy.
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  attempts = 5,
  baseMs = 300,
  shouldRetry: (err: unknown) => boolean = () => true,
): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      if (!shouldRetry(err)) break
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseMs * 2 ** i))
      }
    }
  }
  throw lastError
}
