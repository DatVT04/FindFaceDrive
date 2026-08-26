import { gridThumbnailUrl } from '../../core/drive-urls'
import type { Match } from '../../shared/types'

export interface ResultsGrid {
  render(matches: Match[]): void
  onThresholdChange(handler: (value: number) => void): void
  onDownload(handler: (selected: Match[]) => void): void
  setThreshold(value: number): void
  setDownloadLabel(text: string): void
  setDownloading(busy: boolean): void
  show(): void
  hide(): void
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

  function refreshCount(): void {
    const n = current.length - unselected.size
    count.textContent = `${n}/${current.length} ảnh đã chọn`
    downloadBtn.disabled = n === 0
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
    render(matches) {
      current = matches
      unselected.clear()
      grid.replaceChildren()

      for (const m of matches) {
        const tile = root.createElement('div')
        tile.className = 'result-tile'
        tile.title = m.name

        const img = new Image()
        img.src = gridThumbnailUrl(m.fileId)
        img.loading = 'lazy'
        img.alt = m.name

        const score = root.createElement('span')
        score.className = 'score'
        score.textContent = `${Math.round(m.score * 100)}%`

        tile.append(img, score)
        tile.addEventListener('click', () => {
          const nowUnselected = !tile.classList.contains('unselected')
          tile.classList.toggle('unselected', nowUnselected)
          if (nowUnselected) unselected.add(m.fileId)
          else unselected.delete(m.fileId)
          refreshCount()
        })

        grid.appendChild(tile)
      }

      refreshCount()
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
      downloadBtn.disabled = busy
      if (!busy) downloadBtn.textContent = 'Tải ZIP các ảnh đã chọn'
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
