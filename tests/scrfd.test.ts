import { describe, it, expect } from 'vitest'
import { anchorCenters, decodeStride, iou, nms, NUM_ANCHORS } from '../src/engine/scrfd'

describe('anchorCenters', () => {
  it('sinh đúng số tâm cho lưới 2x2 với 2 anchor mỗi ô', () => {
    const centers = anchorCenters(2, 2, 8, 2)
    expect(centers).toHaveLength(8)
  })

  it('khớp số hàng đầu ra thật của det_500m ở cả ba mức stride', () => {
    // Đã kiểm chứng bằng suy luận thật trên model: đầu ra có dạng
    // [12800,·] / [3200,·] / [800,·] với ảnh vào 640x640 và 2 anchor mỗi ô.
    expect(anchorCenters(640 / 8, 640 / 8, 8, NUM_ANCHORS)).toHaveLength(12800)
    expect(anchorCenters(640 / 16, 640 / 16, 16, NUM_ANCHORS)).toHaveLength(3200)
    expect(anchorCenters(640 / 32, 640 / 32, 32, NUM_ANCHORS)).toHaveLength(800)
  })

  it('đặt tâm tại toạ độ ô nhân với stride, lặp lại theo số anchor', () => {
    const centers = anchorCenters(2, 2, 8, 2)
    expect(centers.slice(0, 4)).toEqual([
      [0, 0],
      [0, 0],
      [8, 0],
      [8, 0],
    ])
    expect(centers.slice(4)).toEqual([
      [0, 8],
      [0, 8],
      [8, 8],
      [8, 8],
    ])
  })
})

describe('decodeStride', () => {
  it('đổi khoảng cách bốn cạnh thành hộp bao quanh tâm', () => {
    // Lưới 1x1, 1 anchor, stride 8 -> tâm (0,0).
    const scores = new Float32Array([0.9])
    // Khoảng cách [trái, trên, phải, dưới] = [1, 2, 3, 4] ô -> nhân 8.
    const bboxes = new Float32Array([1, 2, 3, 4])
    const kps = new Float32Array([1, 1, 2, 2, 3, 3, 4, 4, 5, 5])

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 1)

    expect(out).toHaveLength(1)
    expect(out[0]!.box).toEqual([-8, -16, 24, 32])
  })

  it('đổi khoảng cách điểm mốc thành toạ độ tuyệt đối', () => {
    const scores = new Float32Array([0.9])
    const bboxes = new Float32Array([1, 1, 1, 1])
    const kps = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 1)

    expect(out[0]!.landmarks[0]).toEqual([8, 16])
    expect(out[0]!.landmarks[4]).toEqual([72, 80])
  })

  it('loại bỏ ứng viên dưới ngưỡng tin cậy', () => {
    const scores = new Float32Array([0.9, 0.2])
    const bboxes = new Float32Array([1, 1, 1, 1, 1, 1, 1, 1])
    const kps = new Float32Array(20).fill(1)

    const out = decodeStride(scores, bboxes, kps, 1, 2, 8, 1, 0.5, 1)

    expect(out).toHaveLength(1)
  })

  it('chia toạ độ cho hệ số co để trả về hệ toạ độ ảnh gốc', () => {
    const scores = new Float32Array([0.9])
    const bboxes = new Float32Array([1, 1, 1, 1])
    const kps = new Float32Array(10).fill(1)

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 0.5)

    // Tâm (0,0), khoảng cách 8 mỗi phía, chia hệ số co 0.5 -> nhân đôi.
    expect(out[0]!.box).toEqual([-16, -16, 16, 16])
  })
})

describe('iou', () => {
  it('bằng 1 với hai hộp trùng khít', () => {
    expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBeCloseTo(1, 6)
  })

  it('bằng 0 với hai hộp rời nhau', () => {
    expect(iou([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0)
  })

  it('tính đúng phần chồng lấn một phần', () => {
    // Giao 5x10=50, hợp 100+100-50=150.
    expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(50 / 150, 6)
  })
})

describe('nms', () => {
  const face = (box: [number, number, number, number], detScore: number) => ({
    box,
    landmarks: [] as [number, number][],
    detScore,
  })

  it('giữ hộp điểm cao và bỏ hộp chồng lấn điểm thấp', () => {
    const out = nms([face([0, 0, 10, 10], 0.9), face([1, 1, 11, 11], 0.5)], 0.4)
    expect(out).toHaveLength(1)
    expect(out[0]!.detScore).toBe(0.9)
  })

  it('giữ cả hai khi chúng không chồng lấn', () => {
    const out = nms([face([0, 0, 10, 10], 0.9), face([50, 50, 60, 60], 0.5)], 0.4)
    expect(out).toHaveLength(2)
  })

  it('trả về danh sách sắp giảm dần theo điểm', () => {
    const out = nms([face([0, 0, 10, 10], 0.5), face([50, 50, 60, 60], 0.9)], 0.4)
    expect(out.map((f) => f.detScore)).toEqual([0.9, 0.5])
  })
})
