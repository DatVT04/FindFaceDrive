/**
 * Hàng đợi quét: mỗi lúc chỉ quét một thư mục.
 *
 * Người dùng hay sang thư mục khác khi lượt trước còn đang chạy. Quét song song
 * thì hai lượt giành nhau một engine và cùng bắn vào Drive; bỏ lượt cũ thì phí
 * công đã quét. Nên lượt cũ cứ chạy nốt, thư mục mới chờ tới lượt.
 */
export interface ScanQueue {
  /** Đang quét hoặc đang chờ rồi thì không thêm nữa. */
  enqueue(folderId: string): void
  /** Dừng lượt đang chạy. Thư mục đang chờ (nếu có) được quét tiếp. */
  stop(): void
  running(): string | null
  isWaiting(folderId: string): boolean
}

export function createScanQueue(
  run: (folderId: string, signal: AbortSignal) => Promise<void>,
  onChange: () => void,
): ScanQueue {
  const waiting: string[] = []
  let current: { id: string; abort: AbortController } | null = null

  async function drain(): Promise<void> {
    if (current) return
    while (waiting.length > 0) {
      current = { id: waiting.shift()!, abort: new AbortController() }
      onChange()
      try {
        await run(current.id, current.abort.signal)
      } catch (err) {
        // `run` tự báo lỗi của nó. Ở đây chỉ cần một lượt hỏng không làm kẹt
        // các thư mục đang chờ phía sau.
        console.error('[FindFaceDrive] lượt quét hỏng:', err)
      }
      current = null
    }
    onChange()
  }

  return {
    enqueue(folderId) {
      // Lượt đang chạy đã bị bấm Dừng thì coi như không còn, cho xếp lại.
      const alreadyRunning = current?.id === folderId && !current.abort.signal.aborted
      if (alreadyRunning || waiting.includes(folderId)) return
      waiting.push(folderId)
      if (current) onChange()
      else void drain()
    },
    stop() {
      current?.abort.abort()
    },
    running: () => current?.id ?? null,
    isWaiting: (folderId) => waiting.includes(folderId),
  }
}
