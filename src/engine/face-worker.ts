import { initEngine, detectAndEmbed } from './engine'
import type { DetectedFace } from '../shared/types'

export type WorkerRequest =
  | { type: 'init'; baseUrl: string }
  | { type: 'detect'; id: number; bitmap: ImageBitmap }

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'initError'; message: string }
  | { type: 'result'; id: number; faces: DetectedFace[] }
  | { type: 'error'; id: number; message: string }

function post(msg: WorkerResponse): void {
  ;(self as unknown as Worker).postMessage(msg)
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data

  if (msg.type === 'init') {
    try {
      await initEngine(msg.baseUrl)
      post({ type: 'ready' })
    } catch (err) {
      post({ type: 'initError', message: String(err) })
    }
    return
  }

  try {
    const faces = await detectAndEmbed(msg.bitmap)
    post({ type: 'result', id: msg.id, faces })
  } catch (err) {
    post({ type: 'error', id: msg.id, message: String(err) })
  } finally {
    msg.bitmap.close()
  }
}
