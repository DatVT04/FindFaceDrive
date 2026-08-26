import { describe, it, expect } from 'vitest'
import { estimateSimilarity, ARCFACE_REFERENCE } from '../src/engine/align'

type Pt = [number, number]

describe('estimateSimilarity', () => {
  it('cho ra phép đồng nhất khi nguồn trùng đích', () => {
    const { a, b, tx, ty } = estimateSimilarity(ARCFACE_REFERENCE, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(1, 5)
    expect(b).toBeCloseTo(0, 5)
    expect(tx).toBeCloseTo(0, 4)
    expect(ty).toBeCloseTo(0, 4)
  })

  it('tìm đúng hệ số co khi nguồn bị phóng to gấp đôi', () => {
    const src = ARCFACE_REFERENCE.map(([x, y]) => [x * 2, y * 2] as Pt)
    const { a, b } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(0.5, 5)
    expect(b).toBeCloseTo(0, 5)
  })

  it('tìm đúng phép xoay 90 độ', () => {
    const cx = ARCFACE_REFERENCE.reduce((s, p) => s + p[0], 0) / 5
    const cy = ARCFACE_REFERENCE.reduce((s, p) => s + p[1], 0) / 5
    // Xoay điểm tham chiếu 90 độ quanh trọng tâm của chính nó.
    const src = ARCFACE_REFERENCE.map(([x, y]) => {
      const dx = x - cx
      const dy = y - cy
      return [cx - dy, cy + dx] as Pt
    })
    const { a, b } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(0, 4)
    expect(b).toBeCloseTo(-1, 4)
  })

  it('tìm đúng phép tịnh tiến thuần tuý', () => {
    const src = ARCFACE_REFERENCE.map(([x, y]) => [x + 10, y - 7] as Pt)
    const { a, b, tx, ty } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(1, 5)
    expect(b).toBeCloseTo(0, 5)
    expect(tx).toBeCloseTo(-10, 4)
    expect(ty).toBeCloseTo(7, 4)
  })

  it('khôi phục chính xác một phép biến đổi đã biết', () => {
    // Áp phép biến đổi đã biết (co 1.5, xoay 20 độ, tịnh tiến) lên điểm tham
    // chiếu để tạo nguồn, rồi kiểm tra hàm đưa được nguồn về đúng đích.
    // Đây là trường hợp duy nhất khớp được chính xác: phép biến đổi tương tự
    // chỉ có 4 bậc tự do, với bộ điểm tuỳ ý nó chỉ cho nghiệm xấp xỉ.
    const s = 1.5
    const th = (20 * Math.PI) / 180
    const src = ARCFACE_REFERENCE.map(
      ([x, y]) =>
        [
          s * (x * Math.cos(th) - y * Math.sin(th)) + 30,
          s * (x * Math.sin(th) + y * Math.cos(th)) - 12,
        ] as Pt,
    )

    const { a, b, tx, ty } = estimateSimilarity(src, ARCFACE_REFERENCE)

    src.forEach(([x, y], i) => {
      expect(a * x - b * y + tx).toBeCloseTo(ARCFACE_REFERENCE[i]![0], 4)
      expect(b * x + a * y + ty).toBeCloseTo(ARCFACE_REFERENCE[i]![1], 4)
    })
    // Nghịch đảo của hệ số co ban đầu.
    expect(Math.hypot(a, b)).toBeCloseTo(1 / s, 5)
  })

  it('cho nghiệm xấp xỉ tốt nhất khi bộ điểm không đồng dạng', () => {
    // Bộ điểm tuỳ ý không phải ảnh của điểm tham chiếu qua phép đồng dạng nào.
    // Không khớp chính xác được, nhưng phần dư phải nhỏ so với kích thước mặt.
    const src: Pt[] = [
      [10, 20],
      [50, 22],
      [30, 40],
      [14, 60],
      [46, 61],
    ]
    const { a, b, tx, ty } = estimateSimilarity(src, ARCFACE_REFERENCE)

    const residuals = src.map(([x, y], i) =>
      Math.hypot(
        a * x - b * y + tx - ARCFACE_REFERENCE[i]![0],
        b * x + a * y + ty - ARCFACE_REFERENCE[i]![1],
      ),
    )
    // Khung căn chỉnh là 112px; sai lệch dưới 10px là chấp nhận được.
    expect(Math.max(...residuals)).toBeLessThan(10)
  })

  it('ném lỗi khi các điểm nguồn trùng nhau', () => {
    const src: Pt[] = [
      [5, 5],
      [5, 5],
      [5, 5],
      [5, 5],
      [5, 5],
    ]
    expect(() => estimateSimilarity(src, ARCFACE_REFERENCE)).toThrow()
  })
})

describe('ARCFACE_REFERENCE', () => {
  it('có đúng 5 điểm mốc nằm trong khung 112x112', () => {
    expect(ARCFACE_REFERENCE).toHaveLength(5)
    for (const [x, y] of ARCFACE_REFERENCE) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(112)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(112)
    }
  })
})
