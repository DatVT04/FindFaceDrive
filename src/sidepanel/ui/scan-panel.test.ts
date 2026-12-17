import { describe, it, expect } from 'vitest'
import { scanStatusText, scanViewText, type ScanView } from './scan-panel'
import type { ScanProgress } from '../../core/scanner'

const base: ScanProgress = {
  total: 10,
  done: 10,
  failed: 0,
  skipped: 0,
  folders: 1,
  visited: 1,
  unreadable: 0,
  failedFolders: [],
  listing: false,
}

describe('scanStatusText', () => {
  it('quét trọn vẹn thì chỉ có một dòng gọn', () => {
    expect(scanStatusText(base)).toBe('10/10 ảnh')
  })

  it('đang mở thư mục rỗng vẫn cho thấy đang chạy', () => {
    const text = scanStatusText({ ...base, total: 0, listing: true, visited: 7, currentFolder: 'DAY 1' })
    expect(text).toContain('đã mở 7 thư mục — DAY 1')
  })

  it('nói rõ số ảnh HEIC/RAW bị bỏ qua', () => {
    expect(scanStatusText({ ...base, unreadable: 12 })).toContain('Bỏ qua 12 ảnh')
  })

  it('nêu tên thư mục chưa mở được kèm lý do, nhưng không liệt kê dài dằng dặc', () => {
    const failedFolders = ['A', 'B', 'C', 'D'].map((path) => ({ path, reason: 'không có quyền' }))
    const text = scanStatusText({ ...base, failedFolders })
    expect(text).toContain('4 thư mục chưa mở được: A, B, C, ...')
    expect(text).toContain('Lý do: không có quyền')
  })
})

describe('quét lại mà không có gì mới', () => {
  it('nói thẳng ra thay vì "0/0 ảnh"', () => {
    expect(scanStatusText({ ...base, total: 0, done: 0, skipped: 22 })).toBe(
      'Không có ảnh mới · 22 đã quét trước đó',
    )
    expect(scanStatusText({ ...base, total: 0, done: 0 })).toBe('Không thấy ảnh nào')
  })
})

describe('scanViewText', () => {
  const view: ScanView = { hasFolder: true, hasData: false, state: 'idle' }

  it('không có gì để nói thì để trống', () => {
    expect(scanViewText(view)).toBe('')
  })

  it('đang quét thư mục khác thì gọi rõ tên, không để hiểu nhầm là thư mục này', () => {
    const other = { label: 'DAY 1', progress: { ...base, done: 4 } }
    expect(scanViewText({ ...view, other })).toBe('Đang quét thư mục "DAY 1": 4/10 ảnh')
    expect(scanViewText({ ...view, other, state: 'waiting' })).toContain('đang chờ tới lượt')
  })

  it('bị dừng giữa chừng thì cảnh báo có thể còn thiếu', () => {
    expect(scanViewText({ ...view, progress: base, stopped: true })).toContain('có thể còn thiếu ảnh')
  })
})
