import type { Match, PhotoRecord } from '../shared/types'

/**
 * Ngưỡng mặc định. GIÁ TRỊ TẠM — phải hiệu chỉnh bằng dữ liệu thật ở Task 19
 * trước khi coi là xong. Đặt ngưỡng theo lý thuyết cho ảnh sự kiện thường lệch.
 */
export const DEFAULT_THRESHOLD = 0.35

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
      matches.push({ fileId: rec.fileId, name: rec.name, score: best, box: bestBox })
    }
  }

  matches.sort((a, b) => b.score - a.score)
  return matches
}
