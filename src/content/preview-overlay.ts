import { boxToPercent, faceZoomStyle, type Box } from './preview-geometry'

export interface PreviewData {
  dataUrl: string
  name: string
  score: number
  box: Box | null
  index: number
  total: number
  selected: boolean
  fileId: string
}

export interface PreviewHandlers {
  onNav(delta: number): void
  onToggleSelect(): void
  onClose(): void
}

export interface PreviewOverlay {
  show(data: PreviewData): void
  close(): void
  isOpen(): boolean
}

const ZOOM_PX = 220

/**
 * Lớp xem ảnh to, phủ lên trang Drive.
 *
 * Tự dựng thay vì mượn trình xem của Drive: bám vào DOM nội bộ của Drive là
 * thứ vỡ đầu tiên mỗi lần Google đổi giao diện, mà ở đây ta còn cần vẽ thêm
 * khung khoanh mặt lên ảnh — việc trình xem của Drive không làm được.
 *
 * Dựng trong shadow DOM để CSS của Drive không lọt vào phá bố cục, và CSS của
 * ta cũng không rò ra ngoài làm hỏng trang của họ.
 */
export function createPreviewOverlay(
  doc: Document,
  handlers: PreviewHandlers,
): PreviewOverlay {
  const host = doc.createElement('div')
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:none'
  const shadow = host.attachShadow({ mode: 'open' })

  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .backdrop {
        position: fixed; inset: 0; background: rgba(0,0,0,.85);
        display: flex; flex-direction: column;
        font: 13px/1.5 system-ui, -apple-system, sans-serif; color: #fff;
      }
      .bar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; }
      .name { font-weight: 600; }
      .muted { color: #b0b0b0; }
      .spacer { flex: 1; }
      button {
        font: inherit; color: #fff; background: rgba(255,255,255,.14);
        border: 0; border-radius: 6px; padding: 7px 14px; cursor: pointer;
      }
      button:hover { background: rgba(255,255,255,.26); }
      button:disabled { opacity: .35; cursor: default; }
      button.on { background: #1a73e8; }
      .stage {
        flex: 1; display: flex; align-items: center; justify-content: center;
        gap: 20px; padding: 0 16px 16px; min-height: 0;
      }
      .frame { position: relative; display: flex; min-width: 0; min-height: 0; }
      .frame img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
      .facebox {
        position: absolute; border: 3px solid #00e676;
        border-radius: 3px; box-shadow: 0 0 0 9999px rgba(0,0,0,.35);
      }
      .side { display: flex; flex-direction: column; gap: 8px; align-items: center; }
      .zoom {
        width: ${ZOOM_PX}px; height: ${ZOOM_PX}px; border-radius: 8px;
        border: 2px solid #00e676; background-repeat: no-repeat; flex: none;
      }
      .nav {
        position: absolute; top: 50%; transform: translateY(-50%);
        font-size: 26px; padding: 14px 18px;
      }
      .prev { left: 12px; } .next { right: 12px; }
    </style>
    <div class="backdrop" part="backdrop">
      <div class="bar">
        <span class="name"></span>
        <span class="muted score"></span>
        <span class="spacer"></span>
        <span class="muted counter"></span>
        <button class="select"></button>
        <button class="open">Mở ảnh gốc</button>
        <button class="close">Đóng (Esc)</button>
      </div>
      <div class="stage">
        <div class="frame"><img alt="" /><div class="facebox" hidden></div></div>
        <div class="side">
          <div class="zoom"></div>
          <span class="muted">Mặt đã khớp</span>
        </div>
      </div>
      <button class="nav prev" title="Ảnh trước (←)">‹</button>
      <button class="nav next" title="Ảnh sau (→)">›</button>
    </div>
  `

  const q = <T extends Element>(sel: string) => shadow.querySelector(sel) as T
  const img = q<HTMLImageElement>('img')
  const facebox = q<HTMLElement>('.facebox')
  const zoom = q<HTMLElement>('.zoom')
  const nameEl = q<HTMLElement>('.name')
  const scoreEl = q<HTMLElement>('.score')
  const counter = q<HTMLElement>('.counter')
  const selectBtn = q<HTMLButtonElement>('.select')
  const prevBtn = q<HTMLButtonElement>('.prev')
  const nextBtn = q<HTMLButtonElement>('.next')

  let currentBox: Box | null = null
  let currentFileId = ''
  let open = false

  function placeBox(): void {
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!currentBox || !w || !h) {
      facebox.hidden = true
      zoom.style.backgroundImage = 'none'
      return
    }
    facebox.hidden = false
    Object.assign(facebox.style, boxToPercent(currentBox, w, h))

    const z = faceZoomStyle(currentBox, w, h, ZOOM_PX)
    zoom.style.backgroundImage = `url("${img.src}")`
    zoom.style.backgroundSize = z.backgroundSize
    zoom.style.backgroundPosition = z.backgroundPosition
  }

  img.addEventListener('load', placeBox)

  q<HTMLButtonElement>('.close').addEventListener('click', () => handlers.onClose())
  selectBtn.addEventListener('click', () => handlers.onToggleSelect())
  prevBtn.addEventListener('click', () => handlers.onNav(-1))
  nextBtn.addEventListener('click', () => handlers.onNav(1))
  q<HTMLButtonElement>('.open').addEventListener('click', () => {
    window.open(`https://drive.google.com/file/d/${currentFileId}/view`, '_blank')
  })

  // Bấm ra nền tối thì đóng, nhưng bấm lên chính tấm ảnh thì không — nếu không
  // người dùng lỡ tay bấm vào ảnh là mất luôn cái đang xem.
  q<HTMLElement>('.backdrop').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) handlers.onClose()
  })

  // Chỉ nghe phím khi lớp xem đang mở, và chặn không cho Drive nhận — nếu
  // không mũi tên sẽ vừa chuyển ảnh của ta vừa cuộn lưới của Drive.
  doc.addEventListener(
    'keydown',
    (e) => {
      if (!open) return
      const act: Record<string, () => void> = {
        Escape: () => handlers.onClose(),
        ArrowLeft: () => handlers.onNav(-1),
        ArrowRight: () => handlers.onNav(1),
        ' ': () => handlers.onToggleSelect(),
      }
      const fn = act[e.key]
      if (!fn) return
      e.preventDefault()
      e.stopPropagation()
      fn()
    },
    true,
  )

  doc.documentElement.appendChild(host)

  return {
    show(data) {
      open = true
      host.style.display = 'block'
      currentBox = data.box
      currentFileId = data.fileId

      nameEl.textContent = data.name
      scoreEl.textContent = `giống ${Math.round(data.score * 100)}%`
      counter.textContent = `${data.index + 1}/${data.total}`
      selectBtn.textContent = data.selected ? '✓ Đã chọn' : 'Chưa chọn'
      selectBtn.classList.toggle('on', data.selected)
      prevBtn.disabled = data.index === 0
      nextBtn.disabled = data.index === data.total - 1

      if (img.src !== data.dataUrl) img.src = data.dataUrl
      else placeBox() // Cùng ảnh thì sự kiện load không bắn lại.
    },

    close() {
      open = false
      host.style.display = 'none'
      // Nhả ảnh ra: giữ lại là giữ luôn vài trăm KB data URL trong bộ nhớ.
      img.removeAttribute('src')
      zoom.style.backgroundImage = 'none'
    },

    isOpen: () => open,
  }
}
