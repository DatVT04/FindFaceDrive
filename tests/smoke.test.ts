import { describe, it, expect } from 'vitest'
import { ENGINE_VERSION } from '../src/shared/types'

describe('khung dự án', () => {
  it('import được module dùng chung', () => {
    expect(ENGINE_VERSION).toBe('buffalo_s@1')
  })
})
