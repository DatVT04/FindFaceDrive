import type { PhotoRecord } from '../../shared/types'

export interface Coverage {
  photos: number
  faces: number
  emptyPhotos: number
  /** Số ảnh theo số mặt phát hiện được: [0 mặt, 1 mặt, 2 mặt, ...] */
  histogram: number[]
  /** Số mặt nhỏ hơn 6% chiều rộng ảnh — cỡ mặt hàng sau trong ảnh tập thể. */
  tinyFaces: number
}

const TINY_RATIO = 0.06

/**
 * Thống kê xem khâu phát hiện mặt bắt được những gì.
 *
 * Đây là con số quan trọng nhất để chẩn đoán chất lượng lọc: mặt không được
 * phát hiện thì ảnh đó không bao giờ tìm thấy, kéo ngưỡng kiểu gì cũng vô ích.
 * Phân biệt được "model nhận diện xếp hạng kém" với "model phát hiện bỏ sót
 * mặt" — hai bệnh khác nhau, hai cách chữa khác nhau.
 */
export function computeCoverage(
  records: PhotoRecord[],
  imageWidth = 1024,
): Coverage {
  const histogram: number[] = []
  let faces = 0
  let tinyFaces = 0

  for (const rec of records) {
    const n = rec.faces.length
    histogram[n] = (histogram[n] ?? 0) + 1
    faces += n

    for (const f of rec.faces) {
      const [x0, , x1] = f.box
      if ((x1! - x0!) / imageWidth < TINY_RATIO) tinyFaces++
    }
  }

  for (let i = 0; i < histogram.length; i++) histogram[i] ??= 0

  return {
    photos: records.length,
    faces,
    emptyPhotos: histogram[0] ?? 0,
    histogram,
    tinyFaces,
  }
}

/** Câu tóm tắt một dòng, luôn hiện. */
export function summarize(c: Coverage): string {
  if (c.photos === 0) return 'Chưa quét ảnh nào'
  const avg = (c.faces / c.photos).toFixed(1)
  return `Đã quét ${c.photos} ảnh, thấy ${c.faces} khuôn mặt (trung bình ${avg}/ảnh)`
}

/**
 * Phần chi tiết, chỉ hiện khi người dùng bung ra. Kèm nhận định về việc khâu
 * phát hiện có đang là chỗ nghẽn hay không — con số trần trụi không tự nói lên
 * điều gì với người không làm kỹ thuật.
 */
export function explain(c: Coverage): string[] {
  if (c.photos === 0) return []

  const lines: string[] = []
  const emptyPct = Math.round((c.emptyPhotos / c.photos) * 100)

  lines.push(`${c.emptyPhotos} ảnh không thấy mặt nào (${emptyPct}%)`)

  const crowded = c.histogram.reduce((n, count, faces) => (faces >= 5 ? n + count : n), 0)
  lines.push(`${crowded} ảnh có từ 5 mặt trở lên`)
  lines.push(`${c.tinyFaces} khuôn mặt rất nhỏ (dưới 6% chiều rộng ảnh)`)

  lines.push('')
  if (emptyPct > 15) {
    lines.push(
      `Tỉ lệ ảnh trắng mặt cao bất thường. Nhiều khả năng model phát hiện đang ` +
        `bỏ sót mặt thật, chứ không phải folder có nhiều ảnh phong cảnh. ` +
        `Những ảnh đó sẽ không bao giờ tìm ra, kéo ngưỡng kiểu gì cũng vô ích.`,
    )
  } else {
    lines.push(
      `Tỉ lệ ảnh trắng mặt ở mức bình thường. Nếu vẫn sót ảnh khách thì vấn đề ` +
        `nằm ở khâu xếp hạng chứ không phải khâu phát hiện.`,
    )
  }

  return lines
}
