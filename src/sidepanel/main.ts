import { getToken, withToken } from '../core/auth'
import { openCache, type PhotoCache } from '../core/cache'
import { listImagesDeep, fetchImageBlob } from '../core/drive-client'
import type { PreviewData } from '../content/preview-overlay'
import { buildQuery, rank, DEFAULT_THRESHOLD } from '../core/matcher'
import { scanFolder } from '../core/scanner'
import { downloadAsZip } from '../core/zip'
import { computeCoverage, explain, summarize } from './ui/coverage'
import { createScanPanel } from './ui/scan-panel'
import { createSamplePicker, cropFaceToDataUrl } from './ui/sample-picker'
import { createResultsGrid } from './ui/results-grid'
import { parseFolderId, folderLabelFromTitle } from '../content/folder-id'
import type { DetectedFace, Match, PhotoRecord } from '../shared/types'
import type { WorkerRequest, WorkerResponse } from '../engine/face-worker'

/** Ảnh cỡ này đủ nét cho khuôn mặt mà chỉ nặng ~100KB thay vì ~5MB của bản gốc. */
const DETECT_SIZE = 1024

const scanPanel = createScanPanel(document)
const samplePicker = createSamplePicker(document)
const resultsGrid = createResultsGrid(document)
const errorEl = document.getElementById('error') as HTMLElement
const sampleSection = document.getElementById('sample-section') as HTMLElement
const coverageSection = document.getElementById('coverage-section') as HTMLElement
const coverageSummary = document.getElementById('coverage-summary') as HTMLElement
const coverageDetail = document.getElementById('coverage-detail') as HTMLElement

let cache: PhotoCache
let folderId: string | null = null
let records: PhotoRecord[] = []
let query: Float32Array | null = null
/** Ảnh mẫu đang dùng, tất cả là của cùng một khách. */
let samples: { embedding: Float32Array; thumbUrl: string }[] = []
let threshold = DEFAULT_THRESHOLD

/** Quá số này độ chính xác không tăng thêm, chỉ làm hàng ảnh mẫu rối đi. */
const MAX_SAMPLES = 5
let abort: AbortController | null = null
let loggedFirstError = false

function showError(msg: string): void {
  errorEl.textContent = msg
  errorEl.hidden = false
}

function clearError(): void {
  errorEl.hidden = true
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

// --- Cầu nối tới Web Worker ---------------------------------------------

const worker = new Worker(new URL('./face-worker.js', import.meta.url), { type: 'module' })
const resolvers = new Map<number, (faces: DetectedFace[]) => void>()
const rejecters = new Map<number, (err: Error) => void>()
let nextId = 1

const workerReady = new Promise<void>((resolve, reject) => {
  worker.addEventListener('message', (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data

    if (msg.type === 'ready') return resolve()
    if (msg.type === 'initError') return reject(new Error(msg.message))

    if (msg.type === 'result') resolvers.get(msg.id)?.(msg.faces)
    else rejecters.get(msg.id)?.(new Error(msg.message))

    resolvers.delete(msg.id)
    rejecters.delete(msg.id)
  })

  worker.addEventListener('error', (e) => reject(new Error(`Worker lỗi: ${e.message}`)))
})

worker.postMessage({
  type: 'init',
  baseUrl: chrome.runtime.getURL(''),
} satisfies WorkerRequest)

/** Suy luận một ảnh mất dưới một giây; quá ngần này là worker đã hỏng. */
const DETECT_TIMEOUT_MS = 60_000

function detectFaces(bitmap: ImageBitmap): Promise<DetectedFace[]> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    // Không có timeout thì worker chết lặng sẽ treo luôn luồng gọi nó, và cả
    // mẻ quét đứng im ở 0 mà không báo lỗi gì.
    const timer = setTimeout(() => {
      resolvers.delete(id)
      rejecters.delete(id)
      reject(new Error(`worker không phản hồi sau ${DETECT_TIMEOUT_MS / 1000}s`))
    }, DETECT_TIMEOUT_MS)

    resolvers.set(id, (faces) => {
      clearTimeout(timer)
      resolve(faces)
    })
    rejecters.set(id, (err) => {
      clearTimeout(timer)
      reject(err)
    })

    // Chuyển quyền sở hữu bitmap sang worker để khỏi sao chép cả tấm ảnh.
    worker.postMessage({ type: 'detect', id, bitmap } satisfies WorkerRequest, [bitmap])
  })
}

// --- Quét folder ---------------------------------------------------------

async function runScan(): Promise<void> {
  // Người dùng có thể vừa chuyển folder ngay trước khi bấm quét.
  await syncFolder()
  if (!folderId) {
    return showError(
      'Chưa thấy folder nào. Hãy mở một folder ảnh trên Drive ở tab đang hoạt động ' +
        '(địa chỉ có dạng drive.google.com/drive/folders/...) rồi bấm lại.',
    )
  }

  clearError()
  abort = new AbortController()
  loggedFirstError = false
  scanPanel.setBusy(true)

  try {
    await workerReady
    const token = await getToken()

    await scanFolder(
      folderId,
      {
        listImages: (id) => listImagesDeep(id, token),
        fetchBitmap: async (file) => {
          const blob = await fetchImageBlob(file, token, DETECT_SIZE)
          return createImageBitmap(blob)
        },
        detectFaces,
        getRecord: (fileId) => cache.get(fileId),
        save: (record) => cache.put(record),
      },
      (p) => {
        // Đẩy ra console luôn: nếu quét đứng im thì đây là thứ duy nhất nói
        // được vì sao, và người dùng mở DevTools là thấy ngay.
        if (p.firstError && !loggedFirstError) {
          loggedFirstError = true
          console.error('[FindFaceDrive] ảnh đầu tiên bị lỗi:', p.firstError)
        }
        scanPanel.update(p)
      },
      abort.signal,
    )

    records = await cache.getByFolder(folderId)
    sampleSection.hidden = records.length === 0
    scanPanel.setHasData(records.length > 0)
    refreshCoverage()
  } catch (err) {
    showError(`Quét thất bại: ${describe(err)}`)
  } finally {
    scanPanel.setBusy(false)
    abort = null
  }
}

// --- Ảnh mẫu -------------------------------------------------------------

async function handleSampleFiles(files: File[]): Promise<void> {
  clearError()
  samplePicker.hideFaceChoices()

  const room = MAX_SAMPLES - samples.length
  if (room <= 0) {
    return showError(
      `Đã đủ ${MAX_SAMPLES} ảnh mẫu. Bấm vào một ảnh mẫu để bỏ nó đi rồi thêm ảnh khác.`,
    )
  }

  const crops: ImageBitmap[] = []
  try {
    await workerReady
    const perFile: { faces: DetectedFace[]; bitmap: ImageBitmap }[] = []

    for (const file of files.slice(0, room)) {
      const forDetect = await createImageBitmap(file)
      // detectFaces chuyển quyền sở hữu bitmap sang worker, nên cần một bản
      // thứ hai giữ lại ở đây để cắt ảnh cho người dùng chọn mặt.
      const forCrop = await createImageBitmap(file)
      crops.push(forCrop)
      perFile.push({ faces: await detectFaces(forDetect), bitmap: forCrop })
    }

    const total = perFile.reduce((n, p) => n + p.faces.length, 0)
    if (total === 0) {
      return showError('Ảnh mẫu không rõ mặt. Hãy chọn ảnh khác thấy rõ khuôn mặt hơn.')
    }

    // Ảnh chỉ có đúng một mặt thì dùng luôn, không cần hỏi.
    for (const p of perFile) {
      if (p.faces.length !== 1) continue
      const face = p.faces[0]!
      samples.push({ embedding: face.embedding, thumbUrl: cropFaceToDataUrl(p.bitmap, face.box) })
    }
    syncSamples()

    // Ảnh nhiều mặt: hỏi người dùng đâu là khách. Mỗi lần chỉ hỏi một ảnh.
    const crowded = perFile.find((p) => p.faces.length > 1)
    if (!crowded) return

    // Cắt sẵn ở đây: tới lúc người dùng bấm chọn thì bitmap đã bị đóng rồi.
    const choices = crowded.faces.map((face) => ({
      face,
      thumbUrl: cropFaceToDataUrl(crowded.bitmap, face.box),
    }))
    samplePicker.showFaceChoices(choices, (index) => {
      const picked = choices[index]!
      samples.push({ embedding: picked.face.embedding, thumbUrl: picked.thumbUrl })
      syncSamples()
      samplePicker.hideFaceChoices()
    })
  } catch (err) {
    showError(`Không xử lý được ảnh mẫu: ${describe(err)}`)
  } finally {
    // Ảnh cắt đã thành data URL nên bitmap không cần giữ nữa.
    queueMicrotask(() => crops.forEach((b) => b.close()))
  }
}

/**
 * Dựng lại truy vấn từ các ảnh mẫu đang có. Mọi ảnh mẫu được coi là CÙNG MỘT
 * người: các vector được gộp làm một, nên trộn ảnh của hai người khác nhau sẽ
 * ra một "khuôn mặt trung bình" không giống ai.
 */
function syncSamples(): void {
  samplePicker.showSamples(samples.map((s) => s.thumbUrl))

  if (samples.length === 0) {
    query = null
    resultsGrid.hide()
    return
  }

  query = buildQuery(samples.map((s) => s.embedding))
  resultsGrid.setThreshold(threshold)
  refreshResults(threshold)
  resultsGrid.show()
}

function refreshResults(threshold: number): void {
  if (!query) return
  resultsGrid.render(rank(query, records, threshold))
}

// --- Tải xuống -----------------------------------------------------------

async function handleDownload(selected: Match[]): Promise<void> {
  if (selected.length === 0) return showError('Chưa chọn ảnh nào.')

  clearError()
  resultsGrid.setDownloading(true)
  try {
    await withToken((token) =>
      downloadAsZip(
        selected,
        token,
        `findfacedrive-${selected.length}-anh.zip`,
        (done, total) => resultsGrid.setDownloadLabel(`Đang tải ${done}/${total}...`),
      ),
    )
  } catch (err) {
    showError(`Tải xuống: ${describe(err)}`)
  } finally {
    resultsGrid.setDownloading(false)
  }
}

// --- Theo dõi folder đang mở --------------------------------------------

/**
 * Đọc folder từ chính tab Drive đang mở, thay vì chờ nút trên trang gửi sang.
 * Nhờ vậy panel luôn đúng dù người dùng mở nó bằng cách nào, và tự cập nhật
 * khi họ chuyển sang folder khác.
 *
 * Không cần quyền "tabs": host_permissions cho drive.google.com đã đủ để thấy
 * url và title của đúng những tab đó.
 */
async function readActiveDriveTab(): Promise<{ id: string; label: string } | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    const id = tab?.url ? parseFolderId(tab.url) : null
    if (!id) return null
    return { id, label: folderLabelFromTitle(tab?.title) ?? id }
  } catch {
    return null
  }
}

async function setFolder(found: { id: string; label: string } | null): Promise<void> {
  if (found?.id === folderId) return

  folderId = found?.id ?? null
  query = null
  samples = []
  threshold = DEFAULT_THRESHOLD
  resultsGrid.hide()
  samplePicker.reset()

  if (!folderId) {
    scanPanel.setFolderLabel('Chưa mở folder nào trên Drive')
    scanPanel.setHasData(false)
    scanPanel.resetProgress()
    sampleSection.hidden = true
    coverageSection.hidden = true
    records = []
    return
  }

  scanPanel.setFolderLabel(found!.label)
  records = await cache.getByFolder(folderId)
  sampleSection.hidden = records.length === 0
  scanPanel.setHasData(records.length > 0)
  refreshCoverage()

  // Chỉ hiện thanh tiến độ khi thật sự đã có gì đó được quét. Trước đây nó
  // hiện "0/0 ảnh" với thanh đầy ngay khi chưa làm gì, trông như vừa quét xong.
  if (records.length > 0) {
    scanPanel.update({
      total: records.length,
      done: records.length,
      failed: 0,
      skipped: 0,
      folders: new Set(records.map((r) => r.folderPath ?? '')).size,
      listing: false,
    })
  } else {
    scanPanel.resetProgress()
  }
}

async function syncFolder(): Promise<void> {
  const fromTab = await readActiveDriveTab()
  if (fromTab) return setFolder(fromTab)

  // Tab đang xem không phải folder Drive: dùng lại folder nút đã gửi trước đó,
  // để người dùng chuyển tab đi chỗ khác mà panel không mất kết quả đang xem.
  const { activeFolderId } = await chrome.storage.session.get('activeFolderId')
  if (typeof activeFolderId === 'string' && !folderId) {
    await setFolder({ id: activeFolderId, label: activeFolderId })
  }
}

// --- Khởi động -----------------------------------------------------------

/** Cập nhật phần thống kê phát hiện mặt từ dữ liệu đã quét. */
function refreshCoverage(): void {
  coverageSection.hidden = records.length === 0
  if (records.length === 0) return
  const c = computeCoverage(records)
  coverageSummary.textContent = summarize(c)
  coverageDetail.replaceChildren(
    ...explain(c).map((line) => {
      const p = document.createElement('p')
      p.textContent = line
      return p
    }),
  )
}

async function init(): Promise<void> {
  const versionEl = document.getElementById('app-version')
  if (versionEl) versionEl.textContent = `v${chrome.runtime.getManifest().version}`

  cache = await openCache()
  await syncFolder()

  // Báo ngay lúc mở panel nếu bản đang chạy chưa có Client ID, thay vì để
  // người dùng bấm Quét rồi mới biết. Quan trọng vì triệu chứng của "quên nạp
  // lại extension sau khi build" trông y hệt "chưa cấu hình gì".
  const oauth = (chrome.runtime.getManifest() as { oauth2?: { client_id?: string } }).oauth2
  if (!oauth?.client_id) {
    showError(
      'Bản extension đang chạy chưa có OAuth Client ID. Nếu bạn vừa chạy npm run build, ' +
        'hãy vào chrome://extensions bấm nút tải lại (↻) trên thẻ FindFaceDrive, ' +
        'rồi đóng và mở lại panel này.',
    )
  }

  // Bấm nút trên trang Drive khi panel đang mở: service worker ghi vào storage,
  // panel nghe được và cập nhật ngay thay vì đứng im như không có gì xảy ra.
  chrome.storage.session.onChanged.addListener((changes) => {
    if ('activeFolderId' in changes) void syncFolder()
  })

  // Người dùng chuyển sang folder khác rồi quay lại panel.
  window.addEventListener('focus', () => void syncFolder())

  scanPanel.onScan(() => void runScan())
  scanPanel.onStop(() => abort?.abort())
  samplePicker.onFiles((files) => void handleSampleFiles(files))
  samplePicker.onRemoveSample((index) => {
    samples.splice(index, 1)
    syncSamples()
  })
  
// --- Xem ảnh to trên trang Drive ----------------------------------------

let previewIndex: number | null = null
/** Ảnh 1024px đã tải, khỏi tải lại khi người dùng lật qua lật lại. */
const previewCache = new Map<string, string>()

/** Tab Drive đang mở — nơi lớp xem ảnh được vẽ lên. */
async function driveTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  return tab?.id != null && tab.url?.startsWith('https://drive.google.com/') ? tab.id : null
}

async function previewDataUrl(fileId: string, name: string): Promise<string> {
  const cached = previewCache.get(fileId)
  if (cached) return cached

  // Phải đúng cỡ đã dùng lúc quét: toạ độ khuôn mặt nằm trong hệ toạ độ của
  // tấm ảnh đó, lấy cỡ khác là khung khoanh lệch đi.
  const blob = await withToken((t) =>
    fetchImageBlob({ id: fileId, name, mimeType: 'image/jpeg', modifiedTime: '' }, t, DETECT_SIZE),
  )
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('không đọc được ảnh'))
    reader.readAsDataURL(blob)
  })

  // Giữ tối đa 30 ảnh: đủ để lật qua lại thoải mái mà không phình bộ nhớ.
  if (previewCache.size >= 30) previewCache.delete(previewCache.keys().next().value!)
  previewCache.set(fileId, dataUrl)
  return dataUrl
}

async function openPreview(index: number): Promise<void> {
  const items = resultsGrid.items()
  const m = items[index]
  const tabId = await driveTabId()
  if (!m || tabId === null) {
    return showError('Không thấy tab Drive nào đang mở để hiện ảnh to.')
  }

  previewIndex = index
  try {
    const data: PreviewData = {
      dataUrl: await previewDataUrl(m.fileId, m.name),
      name: m.name,
      score: m.score,
      box: m.box,
      index,
      total: items.length,
      selected: resultsGrid.isSelected(m.fileId),
      fileId: m.fileId,
    }
    await chrome.tabs.sendMessage(tabId, { type: 'showPreview', data })
  } catch (err) {
    previewIndex = null
    showError(`Không mở được ảnh to: ${describe(err)}`)
  }
}

chrome.runtime.onMessage.addListener((msg: { type: string; delta?: number }) => {
  if (previewIndex === null) return

  if (msg.type === 'previewClosed') {
    previewIndex = null
  } else if (msg.type === 'previewNav') {
    const next = previewIndex + (msg.delta ?? 0)
    if (next >= 0 && next < resultsGrid.items().length) void openPreview(next)
  } else if (msg.type === 'previewToggle') {
    const m = resultsGrid.items()[previewIndex]
    if (m) {
      resultsGrid.toggleSelect(m.fileId)
      void openPreview(previewIndex)
    }
  }
})

resultsGrid.onOpen((index) => void openPreview(index))

resultsGrid.onThresholdChange((value) => {
  threshold = value
  refreshResults(value)
})
  resultsGrid.onDownload((selected) => void handleDownload(selected))

  // Nếu engine không khởi tạo được thì báo ngay, đừng để người dùng bấm quét
  // rồi mới thấy lỗi sau vài phút.
  workerReady.catch((err) => showError(`Không khởi tạo được engine: ${describe(err)}`))
}

void init()
