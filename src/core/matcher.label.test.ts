import { describe, expect, it } from 'vitest'
import { labelFromPath } from './matcher'

describe('labelFromPath', () => {
  it('lấy nhãn từ thư mục con', () => {
    expect(labelFromPath('calibration/kiemtra/khach1/DSC01971.jpg')).toBe('khach1')
    expect(labelFromPath('calibration/kiemtra/khac/DSC02202.jpg')).toBe('khac')
  })

  it('giữ nguyên tên file gốc, không cần đổi tên', () => {
    expect(labelFromPath('calibration/kiemtra/nguyen van a/IMG_0042 (1).JPG')).toBe(
      'nguyen van a',
    )
  })

  it('vẫn nhận quy ước cũ khi ảnh nằm thẳng trong kiemtra/', () => {
    expect(labelFromPath('calibration/kiemtra/khach1_001.jpg')).toBe('khach1')
    expect(labelFromPath('calibration/kiemtra/khac_007.jpg')).toBe('khac')
  })

  it('không nhầm khi thư mục gốc cũng tên kiemtra', () => {
    expect(labelFromPath('kiemtra/kiemtra/khach2/a.jpg')).toBe('khach2')
  })

  it('chịu được đường dẫn không có kiemtra', () => {
    expect(labelFromPath('khach3_001.jpg')).toBe('khach3')
  })
})
