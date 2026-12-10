import { describe, expect, it } from 'vitest'
import { computeCoverage, explain, summarize } from './coverage'
import type { PhotoRecord } from '../../shared/types'

function rec(boxes: [number, number, number, number][]): PhotoRecord {
  return {
    fileId: Math.random().toString(36).slice(2),
    folderId: 'f',
    folderIds: ['f'],
    folderPath: '',
    name: 'x.jpg',
    modifiedTime: '',
    engineVersion: 'v1',
    scannedAt: 0,
    faces: boxes.map((box) => ({
      box,
      embedding: new Float32Array(512),
      detScore: 0.9,
    })),
  }
}

describe('computeCoverage', () => {
  it('đếm ảnh, mặt và ảnh không có mặt nào', () => {
    const c = computeCoverage([rec([]), rec([[0, 0, 200, 200]]), rec([[0, 0, 100, 100], [0, 0, 100, 100]])])
    expect(c.photos).toBe(3)
    expect(c.faces).toBe(3)
    expect(c.emptyPhotos).toBe(1)
  })

  it('histogram không có lỗ hổng undefined', () => {
    const c = computeCoverage([rec([]), rec(Array(3).fill([0, 0, 100, 100]))])
    expect(c.histogram).toEqual([1, 0, 0, 1])
  })

  it('đếm mặt nhỏ theo tỉ lệ với chiều rộng ảnh', () => {
    // 50px trên ảnh 1024 là 4.9% — nhỏ. 200px là 19.5% — không nhỏ.
    const c = computeCoverage([rec([[0, 0, 50, 50], [0, 0, 200, 200]])])
    expect(c.tinyFaces).toBe(1)
  })

  it('không chia cho 0 khi chưa quét gì', () => {
    const c = computeCoverage([])
    expect(summarize(c)).toBe('Chưa quét ảnh nào')
    expect(explain(c)).toEqual([])
  })
})

describe('explain', () => {
  it('cảnh báo khi tỉ lệ ảnh trắng mặt cao', () => {
    const records = [...Array(10)].map((_, i) =>
      i < 4 ? rec([]) : rec([[0, 0, 200, 200]]),
    )
    expect(explain(computeCoverage(records)).join(' ')).toContain('bỏ sót mặt thật')
  })

  it('trấn an khi tỉ lệ ảnh trắng mặt bình thường', () => {
    const records = [...Array(10)].map(() => rec([[0, 0, 200, 200]]))
    expect(explain(computeCoverage(records)).join(' ')).toContain('khâu xếp hạng')
  })
})
