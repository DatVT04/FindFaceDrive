import { gridThumbnailUrl } from '../../core/drive-urls'
import type { Match } from '../../shared/types'

export interface ResultsGrid {
  /**
   * `sameGuest`: vẫn tìm khách cũ, chỉ là có thêm ảnh vừa quét xong. Giữ nguyên
   * những tấm người dùng đã bỏ chọn và không tải lại các ô đang hiện.
   */
  render(matches: Match[], sameGuest?: boolean): void
  /** Lưới trống có nhiều nghĩa: chưa quét, đang quét, hay thật sự không có ai. */
  setEmptyReason(reason: keyof typeof EMPTY_TEXT): void
  /** Những tấm đã bỏ chọn, để cất đi khi sang thư mục khác rồi trả lại sau. */
  unselectedIds(): Set<string>
  restoreUnselected(ids: Set<string>): void
  /** Bấm nút xem trên một ô ảnh. */
  onOpen(handler: (index: number) => void): void
  /** Ảnh đang hiển thị, theo đúng thứ tự trên lưới. */
  items(): Match[]
  isSelected(fileId: string): boolean
  toggleSelect(fileId: string): boolean
  onThresholdChange(handler: (value: number) => void): void
  onDownload(handler: (selected: Match[]) => void): void
  setThreshold(value: number): void
  setDownloadLabel(text: string): void
  setDownloading(busy: boolean): void
  show(): void
  hide(): void
}

const EMPTY_TEXT = {
  noMatch: 'Không có ảnh nào đạt độ chặt này. Kéo thanh sang trái để lấy rộng hơn.',
  scanning: 'Đang quét, ảnh của khách sẽ hiện dần ở đây...',
  noData: 'Chưa có ảnh nào được quét ở thư mục này.',
}

export function createResultsGrid(root: Document): ResultsGrid {
  const section = root.getElementById('results-section') as HTMLElement
  const grid = root.getElementById('results-grid') as HTMLElement
  const slider = root.getElementById('threshold') as HTMLInputElement
  const sliderValue = root.getElementById('threshold-value') as HTMLElement
  const count = root.getElementById('result-count') as HTMLElement
  const selectAll = root.getElementById('select-all') as HTMLButtonElement
  const selectNone = root.getElementById('select-none') as HTMLButtonElement
  const downloadBtn = root.getElementById('download-btn') as HTMLButtonElement

  let current: Match[] = []
  const unselected = new Set<string>()
  let openHandler: ((index: number) => void) | null = null
  let downloading = false

  grid.dataset.empty = EMPTY_TEXT.noMatch

  function createTile(m: Match): HTMLElement {
    const tile = root.createElement('div')
    tile.className = 'result-tile'
    tile.classList.toggle('unselected', unselected.has(m.fileId))
    // Quét cả thư mục con thì kết quả trộn nhiều ngày; chỉ mỗi tên file
    // không đủ để biết tấm này thuộc buổi nào.
    tile.title = m.folderPath ? `${m.folderPath}/${m.name}` : m.name
    tile.dataset.fileId = m.fileId

    const img = new Image()
    img.src = gridThumbnailUrl(m.fileId)
    img.loading = 'lazy'
    img.alt = m.name

    const score = root.createElement('span')
    score.className = 'score'
    score.textContent = `${Math.round(m.score * 100)}%`

    // Nút xem tách riêng khỏi thao tác chọn: gộp cả hai vào một cú bấm thì
    // muốn nhìn kỹ một tấm là vô tình bỏ chọn nó.
    const view = root.createElement('button')
    view.className = 'view-btn'
    view.textContent = '⛶'
    view.title = 'Xem ảnh to'
    view.addEventListener('click', (e) => {
      e.stopPropagation()
      // Tra vị trí lúc bấm: ảnh mới quét xong có thể đã chen lên trước ô này.
      openHandler?.(current.findIndex((x) => x.fileId === m.fileId))
    })

    tile.append(img, score, view)

    if (m.folderPath) {
      const where = root.createElement('span')
      where.className = 'folder-tag'
      // Chỉ tầng cuối: đường dẫn đầy đủ không vừa một ô ảnh nhỏ, mà tên
      // thư mục trong cùng mới là thứ phân biệt được.
      where.textContent = m.folderPath.split('/').pop()!
      tile.appendChild(where)
    }
    tile.addEventListener('click', () => {
      const nowUnselected = !tile.classList.contains('unselected')
      tile.classList.toggle('unselected', nowUnselected)
      if (nowUnselected) unselected.add(m.fileId)
      else unselected.delete(m.fileId)
      refreshCount()
    })
    return tile
  }

  function tileFor(fileId: string): HTMLElement | null {
    return grid.querySelector(`[data-file-id="${fileId}"]`)
  }

  function refreshCount(): void {
    const n = current.filter((m) => !unselected.has(m.fileId)).length
    count.textContent = `${n}/${current.length} đã chọn`
    // Đang tải thì nút đang hiện tiến độ, đừng ghi đè.
    if (downloading) return
    downloadBtn.disabled = n === 0
    downloadBtn.textContent = n === 0 ? 'Chưa chọn ảnh' : `Tải ${n} ảnh`
  }

  function setAll(selected: boolean): void {
    unselected.clear()
    if (!selected) current.forEach((m) => unselected.add(m.fileId))
    grid.querySelectorAll('.result-tile').forEach((el) => {
      el.classList.toggle('unselected', !selected)
    })
    refreshCount()
  }

  selectAll.addEventListener('click', () => setAll(true))
  selectNone.addEventListener('click', () => setAll(false))

  slider.addEventListener('input', () => {
    sliderValue.textContent = Number(slider.value).toFixed(2)
  })

  return {
    render(matches, sameGuest = false) {
      const old = new Map<string, HTMLElement>()
      if (sameGuest) {
        grid.querySelectorAll<HTMLElement>('.result-tile').forEach((el) => {
          old.set(el.dataset.fileId!, el)
        })
      } else {
        unselected.clear()
      }

      current = matches
      grid.replaceChildren(...matches.map((m) => old.get(m.fileId) ?? createTile(m)))
      refreshCount()
    },

    setEmptyReason(reason) {
      grid.dataset.empty = EMPTY_TEXT[reason]
    },

    unselectedIds: () => new Set(unselected),

    restoreUnselected(ids) {
      unselected.clear()
      ids.forEach((id) => unselected.add(id))
    },

    onOpen(handler) {
      openHandler = handler
    },

    items: () => current,

    isSelected: (fileId) => !unselected.has(fileId),

    toggleSelect(fileId) {
      const nowSelected = unselected.has(fileId)
      if (nowSelected) unselected.delete(fileId)
      else unselected.add(fileId)
      tileFor(fileId)?.classList.toggle('unselected', !nowSelected)
      refreshCount()
      return nowSelected
    },

    onThresholdChange(handler) {
      slider.addEventListener('input', () => handler(Number(slider.value)))
    },

    onDownload(handler) {
      downloadBtn.addEventListener('click', () => {
        handler(current.filter((m) => !unselected.has(m.fileId)))
      })
    },

    setThreshold(value) {
      slider.value = String(value)
      sliderValue.textContent = value.toFixed(2)
    },

    setDownloadLabel(text) {
      downloadBtn.textContent = text
    },

    setDownloading(busy) {
      downloading = busy
      downloadBtn.disabled = busy
      if (!busy) refreshCount()
    },

    show() {
      section.hidden = false
    },

    hide() {
      section.hidden = true
      current = []
      unselected.clear()
      grid.replaceChildren()
    },
  }
}
