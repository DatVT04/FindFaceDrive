import { describe, it, expect } from 'vitest'
import { parseFolderId, folderLabelFromTitle } from '../src/content/folder-id'

describe('parseFolderId', () => {
  it('lấy được id từ URL folder thường', () => {
    expect(
      parseFolderId('https://drive.google.com/drive/folders/1AwJSCdMiVknLClph5RRrJ4XGd6kgHsw9'),
    ).toBe('1AwJSCdMiVknLClph5RRrJ4XGd6kgHsw9')
  })

  it('lấy được id khi URL có tham số truy vấn', () => {
    expect(parseFolderId('https://drive.google.com/drive/folders/ABC123?usp=sharing')).toBe(
      'ABC123',
    )
  })

  it('lấy được id từ URL dạng u/0', () => {
    expect(parseFolderId('https://drive.google.com/drive/u/0/folders/ABC123')).toBe('ABC123')
  })

  it('trả về null cho trang My Drive gốc', () => {
    expect(parseFolderId('https://drive.google.com/drive/my-drive')).toBeNull()
  })

  it('trả về null cho trang Shared with me', () => {
    expect(parseFolderId('https://drive.google.com/drive/shared-with-me')).toBeNull()
  })

  it('trả về null cho URL không phải Drive', () => {
    expect(parseFolderId('https://example.com/drive/folders/ABC')).toBeNull()
  })
})

describe('folderLabelFromTitle', () => {
  it('cắt bỏ hậu tố Google Drive', () => {
    expect(folderLabelFromTitle('Check In - Google Drive')).toBe('Check In')
  })

  it('cắt được cả khi dùng gạch en', () => {
    expect(folderLabelFromTitle('ẢNH SỰ KIỆN 25.08 HN – Google Drive')).toBe(
      'ẢNH SỰ KIỆN 25.08 HN',
    )
  })

  it('giữ nguyên dấu gạch nằm trong tên folder', () => {
    expect(folderLabelFromTitle('Su kien 25-08 - Google Drive')).toBe('Su kien 25-08')
  })

  it('trả về null khi không có tiêu đề', () => {
    expect(folderLabelFromTitle(undefined)).toBeNull()
  })

  it('trả về null khi cắt xong không còn gì', () => {
    expect(folderLabelFromTitle('Google Drive')).toBeNull()
  })
})
