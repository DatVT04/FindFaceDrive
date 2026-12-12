import type { DetectedFace } from '../../shared/types'

export interface SamplePicker {
  onFiles(handler: (files: File[]) => void): void
  showFaceChoices(
    faces: { face: DetectedFace; thumbUrl: string }[],
    onPick: (index: number) => void,
  ): void
  hideFaceChoices(): void
  /** Hiện khuôn mặt đang dùng làm mẫu, để người dùng biết mình đang tìm ai. */
  showSamples(thumbUrls: string[]): void
  /** Bấm vào một ảnh mẫu để bỏ nó đi. */
  onRemoveSample(handler: (index: number) => void): void
  reset(): void
}

export function createSamplePicker(root: Document): SamplePicker {
  const zone = root.getElementById('drop-zone') as HTMLElement
  const input = root.getElementById('file-input') as HTMLInputElement
  const choices = root.getElementById('face-choices') as HTMLElement
  const list = root.getElementById('face-choice-list') as HTMLElement
  const section = root.getElementById('sample-section') as HTMLElement
  const thumbs = root.getElementById('sample-thumbs') as HTMLElement

  let handler: ((files: File[]) => void) | null = null
  let removeHandler: ((index: number) => void) | null = null

  zone.addEventListener('click', () => input.click())
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      input.click()
    }
  })

  zone.addEventListener('dragover', (e) => {
    e.preventDefault()
    zone.classList.add('over')
  })
  zone.addEventListener('dragleave', () => zone.classList.remove('over'))
  zone.addEventListener('drop', (e) => {
    e.preventDefault()
    zone.classList.remove('over')
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'))
    if (files.length > 0) handler?.(files)
  })

  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])]
    if (files.length > 0) handler?.(files)
    input.value = '' // cho phép chọn lại cùng file lần nữa
  })

  return {
    onFiles(h) {
      handler = h
    },

    showFaceChoices(faces, onPick) {
      list.replaceChildren()
      faces.forEach((f, i) => {
        const img = new Image()
        img.src = f.thumbUrl
        img.title = `Độ tin cậy ${(f.face.detScore * 100).toFixed(0)}%`
        img.addEventListener('click', () => {
          list.querySelectorAll('img').forEach((el) => el.classList.remove('selected'))
          img.classList.add('selected')
          onPick(i)
        })
        list.appendChild(img)
      })
      choices.hidden = false
    },

    hideFaceChoices() {
      choices.hidden = true
    },

    showSamples(thumbUrls) {
      thumbs.replaceChildren(
        ...thumbUrls.map((url, index) => {
          const img = new Image()
          img.src = url
          img.alt = 'Ảnh mẫu của khách'
          img.title = 'Bấm để bỏ ảnh mẫu này'
          img.addEventListener('click', () => removeHandler?.(index))
          return img
        }),
      )
      section.classList.toggle('has-samples', thumbUrls.length > 0)
    },

    onRemoveSample(h) {
      removeHandler = h
    },

    reset() {
      list.replaceChildren()
      choices.hidden = true
      thumbs.replaceChildren()
      section.classList.remove('has-samples')
    },
  }
}

/** Cắt một khuôn mặt ra thành ảnh vuông nhỏ để người dùng nhìn và chọn. */
export function cropFaceToDataUrl(bitmap: ImageBitmap, box: DetectedFace['box']): string {
  const [x1, y1, x2, y2] = box
  const pad = (x2 - x1) * 0.2
  const sx = Math.max(0, x1 - pad)
  const sy = Math.max(0, y1 - pad)
  const sw = Math.min(bitmap.width - sx, x2 - x1 + pad * 2)
  const sh = Math.min(bitmap.height - sy, y2 - y1 + pad * 2)

  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  canvas.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, 128, 128)
  return canvas.toDataURL('image/jpeg', 0.85)
}
