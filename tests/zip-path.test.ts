import { describe, it, expect } from 'vitest'
import { zipPath } from '../src/core/zip'

describe('zipPath', () => {
  it('giữ nguyên tên file khi ảnh nằm ngay thư mục gốc', () => {
    expect(zipPath({ name: 'DSC_0001.jpg', folderPath: '' })).toBe('DSC_0001.jpg')
  })

  it('xếp ảnh vào thư mục con tương ứng trên Drive', () => {
    expect(zipPath({ name: 'DSC_0001.jpg', folderPath: 'DAY 1 12_11' })).toBe(
      'DAY 1 12_11/DSC_0001.jpg',
    )
  })

  it('giữ nhiều tầng thư mục', () => {
    expect(zipPath({ name: 'a.jpg', folderPath: 'DAY 1/Check In' })).toBe(
      'DAY 1/Check In/a.jpg',
    )
  })

  it('thay ký tự Windows không cho phép trong tên thư mục', () => {
    // Drive cho đặt tên kiểu này, Windows thì không giải nén nổi.
    expect(zipPath({ name: 'a.jpg', folderPath: 'DAY 2: có phiên? *' })).toBe(
      'DAY 2- có phiên- -/a.jpg',
    )
  })

  it('bỏ dấu chấm và khoảng trắng ở cuối tên thư mục', () => {
    expect(zipPath({ name: 'a.jpg', folderPath: 'Ảnh sửa.' })).toBe('Ảnh sửa/a.jpg')
  })

  it('lùi về tên file trần khi tên thư mục rỗng sau khi làm sạch', () => {
    expect(zipPath({ name: 'a.jpg', folderPath: '...' })).toBe('a.jpg')
  })

  it('không để dấu chấm của tên thư mục bị hiểu nhầm là phần mở rộng', () => {
    expect(zipPath({ name: 'a.jpg', folderPath: 'v1.2' })).toBe('v1.2/a.jpg')
  })
})
