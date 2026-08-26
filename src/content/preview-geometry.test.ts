import { describe, expect, it } from 'vitest'
import { boxToPercent, faceZoomStyle } from './preview-geometry'

describe('boxToPercent', () => {
  it('đổi toạ độ pixel thành phần trăm', () => {
    expect(boxToPercent([100, 50, 300, 250], 1000, 500)).toEqual({
      left: '10%',
      top: '10%',
      width: '20%',
      height: '40%',
    })
  })

  it('không vỡ khi ảnh chưa có kích thước', () => {
    expect(boxToPercent([0, 0, 10, 10], 0, 0)).toEqual({
      left: '0%',
      top: '0%',
      width: '0%',
      height: '0%',
    })
  })
})

/** So bằng số chứ không bằng chuỗi: sai số dấu phẩy động ở chữ số cuối là
 *  chuyện bình thường và không nói lên điều gì về tính đúng đắn. */
function px(value: string): number[] {
  return value.split(' ').map((v) => Number(v.replace('px', '')))
}

describe('faceZoomStyle', () => {
  const imgW = 1024
  const imgH = 768

  it('phóng mặt cho vừa đúng ô vuông', () => {
    // Mặt 100px, nới 0.6 mỗi bên thành ô cắt 220px, phóng vào ô 200px.
    const s = faceZoomStyle([462, 334, 562, 434], imgW, imgH, 200, 0.6)
    const scale = 200 / 220
    const [w, h] = px(s.backgroundSize)
    expect(w).toBeCloseTo(imgW * scale, 6)
    expect(h).toBeCloseTo(imgH * scale, 6)
  })

  it('kẹp ô cắt vào trong biên khi mặt sát mép trái', () => {
    const s = faceZoomStyle([0, 300, 80, 380], imgW, imgH, 200)
    // Ô cắt phải bắt đầu từ 0, không được âm — nếu âm thì lộ vùng trống.
    expect(s.backgroundPosition.startsWith('0px ')).toBe(true)
  })

  it('kẹp ô cắt vào trong biên khi mặt sát mép phải', () => {
    const s = faceZoomStyle([imgW - 80, 300, imgW, 380], imgW, imgH, 200)
    const side = 80 * 2.2
    const scale = 200 / side
    expect(px(s.backgroundPosition)[0]).toBeCloseTo(-(imgW - side) * scale, 5)
  })

  it('ô cắt không bao giờ lớn hơn ảnh', () => {
    // Mặt chiếm gần hết ảnh: nới ra sẽ vượt biên nếu không kẹp lại.
    const s = faceZoomStyle([0, 0, imgW, imgH], imgW, imgH, 200)
    const scale = 200 / Math.min(imgW, imgH)
    const [w, h] = px(s.backgroundSize)
    expect(w).toBeCloseTo(imgW * scale, 6)
    expect(h).toBeCloseTo(imgH * scale, 6)
  })

  it('không vỡ khi ảnh chưa có kích thước', () => {
    expect(faceZoomStyle([0, 0, 10, 10], 0, 0, 200)).toEqual({
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    })
  })
})

