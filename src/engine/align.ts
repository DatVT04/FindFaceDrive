export type Point = [number, number]

/**
 * Vị trí chuẩn của 5 điểm mốc trong ảnh 112x112 mà ArcFace được huấn luyện.
 * Thứ tự: mắt trái, mắt phải, mũi, khoé miệng trái, khoé miệng phải.
 * Đây là hằng số của mô hình, không được tự ý sửa.
 */
export const ARCFACE_REFERENCE: Point[] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
]

export interface SimilarityTransform {
  /** x' = a*x - b*y + tx ; y' = b*x + a*y + ty */
  a: number
  b: number
  tx: number
  ty: number
}

/**
 * Ước lượng phép biến đổi tương tự (xoay + co giãn đều + tịnh tiến) đưa `src`
 * về `dst` theo nghĩa bình phương tối thiểu. Đây là bài toán Procrustes 2D,
 * có lời giải đóng nên không cần lặp.
 */
export function estimateSimilarity(src: Point[], dst: Point[]): SimilarityTransform {
  const n = src.length
  if (n !== dst.length || n === 0) {
    throw new Error('src và dst phải cùng số điểm và khác rỗng')
  }

  let msx = 0
  let msy = 0
  let mdx = 0
  let mdy = 0
  for (let i = 0; i < n; i++) {
    msx += src[i]![0]
    msy += src[i]![1]
    mdx += dst[i]![0]
    mdy += dst[i]![1]
  }
  msx /= n
  msy /= n
  mdx /= n
  mdy /= n

  let sxx = 0 // Σ (x·u + y·v) — thành phần cùng pha
  let sxy = 0 // Σ (x·v - y·u) — thành phần lệch pha 90 độ
  let norm = 0
  for (let i = 0; i < n; i++) {
    const x = src[i]![0] - msx
    const y = src[i]![1] - msy
    const u = dst[i]![0] - mdx
    const v = dst[i]![1] - mdy
    sxx += x * u + y * v
    sxy += x * v - y * u
    norm += x * x + y * y
  }

  if (norm === 0) throw new Error('Các điểm nguồn trùng nhau, không ước lượng được')

  const a = sxx / norm
  const b = sxy / norm
  const tx = mdx - (a * msx - b * msy)
  const ty = mdy - (b * msx + a * msy)

  return { a, b, tx, ty }
}

/**
 * Cắt và căn chỉnh một khuôn mặt về ảnh 112x112 chuẩn ArcFace.
 * Ma trận canvas setTransform(a, b, c, d, e, f) tính x' = a*x + c*y + e nên
 * tham số c chính là -b của ta.
 */
export function alignFace(
  source: ImageBitmap | OffscreenCanvas,
  landmarks: Point[],
): OffscreenCanvas {
  const { a, b, tx, ty } = estimateSimilarity(landmarks, ARCFACE_REFERENCE)
  const canvas = new OffscreenCanvas(112, 112)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(a, b, -b, a, tx, ty)
  ctx.drawImage(source, 0, 0)
  return canvas
}
