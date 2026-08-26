import { describe, expect, it } from 'vitest'
import { explainAuthError } from './auth-errors'

const ID = 'jdejpikgjiejlkboodgpbcidjgbdkpdh'

describe('explainAuthError', () => {
  it('bad client id: chỉ ra phải sửa Item ID, kèm ID đúng', () => {
    const msg = explainAuthError(
      "OAuth2 request failed: Service responded with error: 'bad client id: 2990.apps.googleusercontent.com'",
      ID,
    )
    expect(msg).toContain('Item ID')
    expect(msg).toContain(ID)
    // Không được để lọt nguyên văn tiếng Anh của Google ra giao diện.
    expect(msg).not.toContain('OAuth2 request failed')
  })

  it('access_denied: chỉ ra phải thêm vào Test users', () => {
    expect(explainAuthError('access_denied', ID)).toContain('Test users')
  })

  it('người dùng tự huỷ: nói rõ là do bấm huỷ', () => {
    expect(explainAuthError('The user did not approve access.', ID)).toContain('huỷ')
  })

  it('lỗi mạng', () => {
    expect(explainAuthError('Network error occurred', ID)).toContain('mạng')
  })

  it('lỗi lạ thì giữ nguyên văn, không nuốt mất thông tin', () => {
    const raw = 'Some unexpected failure 0x8007'
    expect(explainAuthError(raw, ID)).toBe(raw)
  })

  it('không phân biệt hoa thường', () => {
    expect(explainAuthError('BAD CLIENT ID: xxx', ID)).toContain('Item ID')
  })
})
