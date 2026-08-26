import type { Point } from './align'

export type Box = [number, number, number, number]

export interface Candidate {
  box: Box
  landmarks: Point[]
  detScore: number
}

export const DET_THRESHOLD = 0.5
export const NMS_IOU = 0.4
export const DET_SIZE = 640
/** SCRFD-500M dùng 2 anchor cho mỗi ô lưới, ở cả ba mức stride. */
export const NUM_ANCHORS = 2
export const STRIDES = [8, 16, 32] as const

/**
 * Tâm của từng anchor, duyệt theo thứ tự hàng trước cột sau, mỗi ô lặp lại
 * `numAnchors` lần — khớp với cách SCRFD sắp xếp đầu ra.
 */
export function anchorCenters(
  height: number,
  width: number,
  stride: number,
  numAnchors: number,
): Point[] {
  const centers: Point[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let a = 0; a < numAnchors; a++) {
        centers.push([x * stride, y * stride])
      }
    }
  }
  return centers
}

/**
 * Giải mã đầu ra của một mức stride.
 * SCRFD dự đoán khoảng cách (tính theo số ô) từ tâm anchor tới bốn cạnh của
 * hộp, và tới từng điểm mốc. Nhân stride để về pixel, chia `scale` để về hệ
 * toạ độ của ảnh gốc trước khi bị co cho vừa khung 640x640.
 */
export function decodeStride(
  scores: Float32Array,
  bboxes: Float32Array,
  kps: Float32Array,
  gridHeight: number,
  gridWidth: number,
  stride: number,
  numAnchors: number,
  threshold: number,
  scale: number,
): Candidate[] {
  const centers = anchorCenters(gridHeight, gridWidth, stride, numAnchors)
  const out: Candidate[] = []

  for (let i = 0; i < scores.length; i++) {
    const score = scores[i]!
    if (score < threshold) continue

    const [cx, cy] = centers[i]!
    const b = i * 4
    const box: Box = [
      (cx - bboxes[b]! * stride) / scale,
      (cy - bboxes[b + 1]! * stride) / scale,
      (cx + bboxes[b + 2]! * stride) / scale,
      (cy + bboxes[b + 3]! * stride) / scale,
    ]

    const k = i * 10
    const landmarks: Point[] = []
    for (let j = 0; j < 5; j++) {
      landmarks.push([
        (cx + kps[k + j * 2]! * stride) / scale,
        (cy + kps[k + j * 2 + 1]! * stride) / scale,
      ])
    }

    out.push({ box, landmarks, detScore: score })
  }

  return out
}

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a[0], b[0])
  const y1 = Math.max(a[1], b[1])
  const x2 = Math.min(a[2], b[2])
  const y2 = Math.min(a[3], b[3])

  const w = Math.max(0, x2 - x1)
  const h = Math.max(0, y2 - y1)
  const inter = w * h
  if (inter === 0) return 0

  const areaA = (a[2] - a[0]) * (a[3] - a[1])
  const areaB = (b[2] - b[0]) * (b[3] - b[1])
  return inter / (areaA + areaB - inter)
}

/** Ba mức stride thường cùng bắt một khuôn mặt; NMS gộp chúng lại làm một. */
export function nms(candidates: Candidate[], iouThreshold: number): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.detScore - a.detScore)
  const kept: Candidate[] = []

  for (const c of sorted) {
    if (kept.every((k) => iou(k.box, c.box) <= iouThreshold)) {
      kept.push(c)
    }
  }
  return kept
}
