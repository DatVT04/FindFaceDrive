import { describe, it, expect } from 'vitest'
import { l2normalize, cosine, buildQuery, rank } from '../src/core/matcher'
import type { PhotoRecord, StoredFace } from '../src/shared/types'

function vec(...xs: number[]): Float32Array {
  return new Float32Array(xs)
}

function face(embedding: Float32Array, detScore = 0.9): StoredFace {
  return { box: [0, 0, 10, 10], detScore, embedding }
}

function record(fileId: string, faces: StoredFace[]): PhotoRecord {
  return {
    fileId,
    folderId: 'F',
    folderIds: ['F'],
    folderPath: '',
    name: `${fileId}.jpg`,
    modifiedTime: '',
    faces,
    engineVersion: 'buffalo_s@1',
    scannedAt: 0,
  }
}

describe('l2normalize', () => {
  it('đưa độ dài vector về 1', () => {
    const v = l2normalize(vec(3, 4))
    expect(v[0]).toBeCloseTo(0.6, 6)
    expect(v[1]).toBeCloseTo(0.8, 6)
  })

  it('không chia cho 0 với vector rỗng', () => {
    const v = l2normalize(vec(0, 0))
    expect(v[0]).toBe(0)
    expect(v[1]).toBe(0)
  })
})

describe('cosine', () => {
  it('bằng 1 với hai vector giống hệt', () => {
    const a = l2normalize(vec(1, 2, 3))
    expect(cosine(a, a)).toBeCloseTo(1, 6)
  })

  it('bằng 0 với hai vector vuông góc', () => {
    expect(cosine(l2normalize(vec(1, 0)), l2normalize(vec(0, 1)))).toBeCloseTo(0, 6)
  })

  it('bằng -1 với hai vector ngược chiều', () => {
    expect(cosine(l2normalize(vec(1, 0)), l2normalize(vec(-1, 0)))).toBeCloseTo(-1, 6)
  })
})

describe('buildQuery', () => {
  it('trung bình nhiều vector rồi chuẩn hoá lại', () => {
    const q = buildQuery([l2normalize(vec(1, 0)), l2normalize(vec(0, 1))])
    expect(q[0]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(q[1]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('một vector duy nhất thì giữ nguyên', () => {
    const a = l2normalize(vec(1, 2, 2))
    const q = buildQuery([a])
    expect(cosine(q, a)).toBeCloseTo(1, 6)
  })

  it('ném lỗi khi không có vector nào', () => {
    expect(() => buildQuery([])).toThrow()
  })
})

describe('rank', () => {
  const target = l2normalize(vec(1, 0, 0))
  const other = l2normalize(vec(0, 1, 0))

  it('chỉ trả về ảnh đạt ngưỡng', () => {
    const records = [record('a', [face(target)]), record('b', [face(other)])]
    const out = rank(target, records, 0.5)
    expect(out.map((m) => m.fileId)).toEqual(['a'])
  })

  it('lấy điểm cao nhất trong các mặt của một ảnh nhóm', () => {
    const records = [record('nhom', [face(other), face(target), face(other)])]
    const out = rank(target, records, 0.5)
    expect(out).toHaveLength(1)
    expect(out[0]!.score).toBeCloseTo(1, 6)
  })

  it('trả về box của đúng khuôn mặt khớp nhất', () => {
    const matching: StoredFace = { box: [5, 6, 7, 8], detScore: 0.9, embedding: target }
    const records = [record('nhom', [face(other), matching])]
    const out = rank(target, records, 0.5)
    expect(out[0]!.box).toEqual([5, 6, 7, 8])
  })

  it('sắp xếp giảm dần theo điểm', () => {
    const mid = l2normalize(vec(1, 1, 0))
    const records = [record('a', [face(mid)]), record('b', [face(target)])]
    const out = rank(target, records, 0.5)
    expect(out.map((m) => m.fileId)).toEqual(['b', 'a'])
  })

  it('bỏ qua ảnh không có khuôn mặt nào', () => {
    const records = [record('trong', [])]
    expect(rank(target, records, 0.0)).toEqual([])
  })
})
