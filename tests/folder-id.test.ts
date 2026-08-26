import { describe, it, expect } from 'vitest'
import { parseFolderId } from '../src/content/folder-id'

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
