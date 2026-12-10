import type { Match, PhotoRecord } from '../shared/types'

/**
 * Ngưỡng mặc định. GIÁ TRỊ TẠM — phải hiệu chỉnh bằng dữ liệu thật ở Task 19
 * trước khi coi là xong. Đặt ngưỡng theo lý thuyết cho ảnh sự kiện thường lệch.
 */
export const DEFAULT_THRESHOLD = 0.35

/**
 * Đọc nhãn khách từ đường dẫn ảnh kiểm tra.
 *
 * Ưu tiên thư mục con: `kiemtra/khach1/DSC01971.jpg` cho nhãn `khach1`. Kéo thả
 * ảnh vào thư mục nhanh hơn nhiều so với đổi tên từng file, mà gán nhãn là việc
 * tay chân duy nhất trong toàn bộ quy trình hiệu chỉnh — đừng để nó chặn đường.
 *
 * Vẫn chấp nhận quy ước cũ `kiemtra/khach1_001.jpg` cho ai đã trót đặt tên.
 */
export function labelFromPath(relativePath: string): string {
  const parts = relativePath.split('/')
  const i = parts.lastIndexOf('kiemtra')
  // Có thư mục con giữa kiemtra/ và tên file thì đó là nhãn.
  if (i !== -1 && parts.length - i > 2) return parts[i + 1]!
  return parts[parts.length - 1]!.split('_')[0]!
}

export function l2normalize(v: Float32Array): Float32Array {
  let sum = 0
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!
  const norm = Math.sqrt(sum)
  const out = new Float32Array(v.length)
  if (norm === 0) return out
  for (let i = 0; i < v.length; i++) out[i] = v[i]! / norm
  return out
}

/** Với vector đã chuẩn hoá L2, cosine rút gọn thành tích vô hướng. */
export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!
  return dot
}

/**
 * Gộp nhiều vector mẫu thành một vector truy vấn.
 * Trung bình rồi chuẩn hoá lại: nhiễu của từng ảnh triệt tiêu nhau, đặc trưng
 * chung của người đó được giữ lại. Nhiều ảnh mẫu ổn định hơn hẳn một ảnh.
 */
export function buildQuery(embeddings: Float32Array[]): Float32Array {
  if (embeddings.length === 0) {
    throw new Error('Cần ít nhất một vector để dựng truy vấn')
  }
  const dim = embeddings[0]!.length
  const acc = new Float32Array(dim)
  for (const e of embeddings) {
    for (let i = 0; i < dim; i++) acc[i]! += e[i]!
  }
  return l2normalize(acc)
}

/** Xếp hạng ảnh theo độ giống với truy vấn, lọc theo ngưỡng, sắp giảm dần. */
export function rank(
  query: Float32Array,
  records: PhotoRecord[],
  threshold: number,
): Match[] {
  const matches: Match[] = []

  for (const rec of records) {
    let best = -Infinity
    let bestBox: Match['box'] | null = null

    for (const f of rec.faces) {
      const s = cosine(query, f.embedding)
      if (s > best) {
        best = s
        bestBox = f.box
      }
    }

    if (bestBox !== null && best >= threshold) {
      matches.push({
        fileId: rec.fileId,
        name: rec.name,
        folderPath: rec.folderPath ?? '',
        score: best,
        box: bestBox,
      })
    }
  }

  matches.sort((a, b) => b.score - a.score)
  return matches
}
