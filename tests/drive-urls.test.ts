import { describe, it, expect } from 'vitest'
import {
  resizeThumbnailLink,
  fallbackThumbnailUrl,
  gridThumbnailUrl,
  originalMediaUrl,
} from '../src/core/drive-urls'

describe('resizeThumbnailLink', () => {
  it('thay hậu tố =s220 thành kích thước mong muốn', () => {
    const link = 'https://lh3.googleusercontent.com/abc123=s220'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('thay được cả hậu tố dạng =w200-h150', () => {
    const link = 'https://lh3.googleusercontent.com/abc123=w200-h150'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('gắn thêm hậu tố nếu URL chưa có', () => {
    const link = 'https://lh3.googleusercontent.com/abc123'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('trả về null khi không có link', () => {
    expect(resizeThumbnailLink(undefined, 1024)).toBeNull()
  })
})

describe('các URL dự phòng', () => {
  it('fallbackThumbnailUrl dựng đúng URL thumbnail của Drive', () => {
    expect(fallbackThumbnailUrl('FILE1', 1024)).toBe(
      'https://drive.google.com/thumbnail?id=FILE1&sz=w1024',
    )
  })

  it('gridThumbnailUrl dùng cỡ nhỏ cho lưới kết quả', () => {
    expect(gridThumbnailUrl('FILE1')).toBe(
      'https://drive.google.com/thumbnail?id=FILE1&sz=w400',
    )
  })

  it('originalMediaUrl trỏ tới endpoint tải ảnh gốc', () => {
    expect(originalMediaUrl('FILE1')).toBe(
      'https://www.googleapis.com/drive/v3/files/FILE1?alt=media&supportsAllDrives=true',
    )
  })
})
