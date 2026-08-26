import * as ort from 'onnxruntime-web/webgpu'
import { alignFace, type Point } from './align'
import {
  decodeStride,
  nms,
  DET_SIZE,
  DET_THRESHOLD,
  NMS_IOU,
  NUM_ANCHORS,
  STRIDES,
  type Candidate,
} from './scrfd'
import { l2normalize } from '../core/matcher'
import type { DetectedFace } from '../shared/types'

let detSession: ort.InferenceSession | null = null
let recSession: ort.InferenceSession | null = null

/**
 * Vì sao không bật WASM đa luồng: đa luồng cần SharedArrayBuffer, cái đó cần
 * cross-origin isolation (COEP require-corp), mà bật COEP lại chặn luôn việc
 * tải ảnh thumbnail từ lh3.googleusercontent.com — đúng thứ ta cần. Hai yêu
 * cầu xung đột trực tiếp, nên chọn: giữ ảnh tải được, chấp nhận một luồng.
 * WebGPU không dính ràng buộc này nên được ưu tiên khi máy hỗ trợ.
 */
export async function initEngine(baseUrl: string): Promise<void> {
  if (detSession && recSession) return

  ort.env.wasm.wasmPaths = `${baseUrl}ort/`
  ort.env.wasm.numThreads = 1

  const providers: ('webgpu' | 'wasm')[] =
    typeof navigator !== 'undefined' && 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm']

  const opts: ort.InferenceSession.SessionOptions = {
    executionProviders: providers,
    graphOptimizationLevel: 'all',
  }

  detSession = await ort.InferenceSession.create(`${baseUrl}models/det_500m.onnx`, opts)
  recSession = await ort.InferenceSession.create(`${baseUrl}models/w600k_mbf.onnx`, opts)

  // Giải mã ở dưới dựa vào thứ tự vị trí của 9 đầu ra (3 điểm tin cậy, 3 hộp
  // bao, 3 điểm mốc). Nếu model bị thay bằng bản khác cấu trúc, hỏng ở đây
  // sẽ là kết quả sai âm thầm chứ không phải lỗi — nên chặn ngay từ đầu.
  if (detSession.outputNames.length !== 9) {
    throw new Error(
      `Model phát hiện mặt có ${detSession.outputNames.length} đầu ra, cần đúng 9. ` +
        'File model không đúng bản SCRFD mong đợi.',
    )
  }
}

/** Co ảnh cho vừa khung vuông, dán vào góc trên trái, phần thừa để đen. */
function letterbox(
  bitmap: ImageBitmap,
  size: number,
): { canvas: OffscreenCanvas; scale: number } {
  const scale = Math.min(size / bitmap.width, size / bitmap.height)
  const canvas = new OffscreenCanvas(size, size)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(bitmap, 0, 0, bitmap.width * scale, bitmap.height * scale)
  return { canvas, scale }
}

/** RGBA của canvas -> tensor NCHW RGB đã chuẩn hoá. */
function toTensor(canvas: OffscreenCanvas, mean: number, std: number): ort.Tensor {
  const { width: w, height: h } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
  const out = new Float32Array(3 * w * h)
  const plane = w * h

  for (let i = 0; i < plane; i++) {
    out[i] = (data[i * 4]! - mean) / std
    out[plane + i] = (data[i * 4 + 1]! - mean) / std
    out[plane * 2 + i] = (data[i * 4 + 2]! - mean) / std
  }
  return new ort.Tensor('float32', out, [1, 3, h, w])
}

async function detect(bitmap: ImageBitmap): Promise<Candidate[]> {
  const { canvas, scale } = letterbox(bitmap, DET_SIZE)
  const input = toTensor(canvas, 127.5, 128.0)

  const session = detSession!
  const result = await session.run({ [session.inputNames[0]!]: input })
  const names = session.outputNames

  const candidates: Candidate[] = []
  STRIDES.forEach((stride, i) => {
    const grid = DET_SIZE / stride
    candidates.push(
      ...decodeStride(
        result[names[i]!]!.data as Float32Array,
        result[names[i + 3]!]!.data as Float32Array,
        result[names[i + 6]!]!.data as Float32Array,
        grid,
        grid,
        stride,
        NUM_ANCHORS,
        DET_THRESHOLD,
        scale,
      ),
    )
  })

  return nms(candidates, NMS_IOU)
}

async function embed(bitmap: ImageBitmap, landmarks: Point[]): Promise<Float32Array> {
  const aligned = alignFace(bitmap, landmarks)
  const input = toTensor(aligned, 127.5, 127.5)
  const session = recSession!
  const result = await session.run({ [session.inputNames[0]!]: input })
  const raw = result[session.outputNames[0]!]!.data as Float32Array
  return l2normalize(raw)
}

/**
 * Hàng đợi tuần tự cho mọi lời gọi suy luận.
 *
 * Bản WASM đang dùng là biến thể asyncify: nó tạm dừng rồi khôi phục ngăn xếp
 * wasm mỗi lần chờ, và cơ chế đó KHÔNG chịu được lời gọi lồng nhau. Gọi
 * session.run() đồng thời từ nhiều nơi thì chúng khoá chết nhau — không lời
 * gọi nào xong, cũng không lời gọi nào báo lỗi. Đã kiểm chứng: bắn 6 lời gọi
 * song song làm treo cứng cả trang.
 *
 * Xếp hàng ở đây chứ không phải ở tầng gọi, vì ràng buộc này thuộc về engine.
 * Tầng quét vẫn tải 6 ảnh song song — tải mới là chỗ nghẽn thật, còn suy luận
 * chỉ mất ~0.4 giây mỗi ảnh.
 */
let queue: Promise<unknown> = Promise.resolve()

function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  // Nuốt lỗi ở bản sao dùng để nối hàng, nếu không một ảnh hỏng sẽ làm hỏng
  // cả chuỗi phía sau.
  queue = run.then(
    () => {},
    () => {},
  )
  return run
}

export function detectAndEmbed(bitmap: ImageBitmap): Promise<DetectedFace[]> {
  return serialize(async () => {
    const candidates = await detect(bitmap)
    const faces: DetectedFace[] = []

    for (const c of candidates) {
      faces.push({
        box: c.box,
        landmarks: c.landmarks,
        detScore: c.detScore,
        embedding: await embed(bitmap, c.landmarks),
      })
    }
    return faces
  })
}
