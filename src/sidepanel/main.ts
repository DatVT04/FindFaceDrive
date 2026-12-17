import { getToken, withToken } from '../core/auth'
import { openCache, type PhotoCache } from '../core/cache'
import { DriveError, listImagesDeep, fetchImageBlob } from '../core/drive-client'
import type { PreviewData } from '../content/preview-overlay'
import { buildQuery, rank, DEFAULT_THRESHOLD } from '../core/matcher'
import { createScanQueue } from '../core/scan-queue'
import { scanFolder, type ScanProgress } from '../core/scanner'
import { downloadAsZip, safeSegment, saveToFolder } from '../core/zip'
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
/** Ảnh đã quét của thư mục đang mở, theo fileId. */
let records = new Map<string, PhotoRecord>()
let query: Float32Array | null = null

/**
 * Những gì đang làm dở ở từng thư mục. Bảng tự đổi theo thư mục trên Drive, nên
 * chỉ lỡ bấm sang chỗ khác rồi quay lại mà mất ảnh mẫu thì rất bực.
 */
interface FolderSession {
  label: string
  /** Ảnh mẫu đang dùng, tất cả là của cùng một khách. */
  samples: { embedding: Float32Array; thumbUrl: string }[]
  threshold: number
  /** Những tấm người dùng đã bỏ chọn trong kết quả. */
  unselected: Set<string>
  progress?: ScanProgress
  scanError?: string
  stopped: boolean
  /** Lúc quét trọn vẹn gần nhất, 0 là chưa. */
  scannedAt: number
}
const sessions = new Map<string, FolderSession>()

function sessionOf(id: string): FolderSession {
  let session = sessions.get(id)
  if (!session) {
    session = {
      label: id,
      samples: [],
      threshold: DEFAULT_THRESHOLD,
      unselected: new Set(),
      stopped: false,
      scannedAt: 0,
    }
    sessions.set(id, session)
  }
  return session
}

/**
 * Vừa quét xong trong khoảng này thì thả ảnh khách tiếp theo không cần hỏi lại
 * Drive: tìm liền hai mươi khách mà lần nào cũng dò lại cả cây thư mục thì phí.
 */
const FRESH_MS = 5 * 60_000
/** Lưới kết quả cập nhật thưa thôi, để người dùng còn bấm chọn được trong lúc quét. */
const LIVE_REFRESH_MS = 2000

/** Quá số này độ chính xác không tăng thêm, chỉ làm hàng ảnh mẫu rối đi. */
const MAX_SAMPLES = 5

function showError(msg: string): void {
  errorEl.textContent = msg
  errorEl.hidden = false
}

function clearError(): void {
  errorEl.hidden = true
}

function describe(err: unknown): string {
  // Tới được đây nghĩa là đã tự xin phiên mới mà Google vẫn từ chối.
  if (err instanceof DriveError && err.status === 401) {
    return 'Google không nhận phiên đăng nhập. Hãy đóng rồi mở lại bảng này và thử lại.'
  }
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

/** Tên thư mục lúc xếp hàng; tiêu đề tab đổi theo chỗ khác nên không đọc lại được. */
const scanLabels = new Map<string, string>()
const queue = createScanQueue(scanOne, renderScan)
let lastLiveRefresh = 0

function requestScan(id: string): void {
  scanLabels.set(id, sessionOf(id).label)
  queue.enqueue(id)
}

async function handleScanClick(): Promise<void> {
  // Người dùng có thể vừa chuyển folder ngay trước khi bấm quét.
  await syncFolder()
  if (!folderId) {
    return showError(
      'Chưa thấy folder nào. Hãy mở một folder ảnh trên Drive ở tab đang hoạt động ' +
        '(địa chỉ có dạng drive.google.com/drive/folders/...) rồi bấm lại.',
    )
  }
  clearError()
  requestScan(folderId)
}

/** Một lượt quét. Thư mục đang mở có thể đổi bất cứ lúc nào trong khi nó chạy. */
async function scanOne(id: string, signal: AbortSignal): Promise<void> {
  const session = sessionOf(id)
  session.progress = undefined
  session.scanError = undefined
  session.stopped = false
  let loggedFirstError = false

  try {
    await workerReady
    // Xin token ngay từ đầu để lỗi đăng nhập hiện ra trước khi quét. Sau đó mọi
    // lời gọi đi qua withToken: quét lâu hơn một giờ thì token hết hạn giữa chừng.
    await getToken()

    await scanFolder(
      id,
      {
        listImages: (root, report) => listImagesDeep(root, withToken, report, { signal }),
        fetchBitmap: async (file) => {
          const blob = await fetchImageBlob(file, withToken, DETECT_SIZE)
          return createImageBitmap(blob)
        },
        detectFaces,
        getRecord: (fileId) => cache.get(fileId),
        save: async (record) => {
          await cache.put(record)
          showLive(record)
        },
      },
      (p) => {
        // Đẩy ra console luôn: nếu quét đứng im thì đây là thứ duy nhất nói
        // được vì sao, và người dùng mở DevTools là thấy ngay.
        if (p.firstError && !loggedFirstError) {
          loggedFirstError = true
          console.error('[FindFaceDrive] ảnh đầu tiên bị lỗi:', p.firstError)
        }
        session.progress = p
        renderScan()
      },
      signal,
    )
    session.stopped = signal.aborted
    if (!signal.aborted) session.scannedAt = Date.now()
  } catch (err) {
    // Bỏ tiến độ dở dang, nếu không dòng trạng thái cứ ghi "Đang mở thư mục...".
    session.progress = undefined
    session.scanError = `Quét thất bại: ${describe(err)}`
    if (id === folderId) showError(session.scanError)
  }
  // Quét thư mục cha cũng làm đầy dữ liệu của thư mục con đang mở, nên nạp lại
  // bất kể vừa quét thư mục nào.
  await loadRecords()
}

/** Ảnh vừa quét xong thì đưa vào kết quả dần, không bắt chờ hết cả thư mục. */
function showLive(record: PhotoRecord): void {
  if (!folderId || !record.folderIds.includes(folderId)) return
  records.set(record.fileId, {
    ...record,
    folderPath: record.folderPaths?.[folderId] ?? record.folderPath,
  })
  const now = Date.now()
  if (now - lastLiveRefresh < LIVE_REFRESH_MS) return
  lastLiveRefresh = now
  refreshResults(true)
}

/** Nạp dữ liệu đã quét của thư mục đang mở rồi vẽ lại những gì dựa vào nó. */
async function loadRecords(): Promise<void> {
  const id = folderId
  const found = id ? await cache.getByFolder(id) : []
  if (id !== folderId) return // đã sang thư mục khác trong lúc chờ
  records = new Map(found.map((r) => [r.fileId, r]))
  refreshCoverage()
  refreshResults(true)
  renderScan()
}

function renderScan(): void {
  const running = queue.running()
  const session = folderId ? sessionOf(folderId) : null
  const state = !folderId
    ? 'idle'
    : running === folderId
      ? 'running'
      : queue.isWaiting(folderId)
        ? 'waiting'
        : 'idle'

  scanPanel.render({
    hasFolder: folderId !== null,
    hasData: records.size > 0,
    state,
    progress: session?.progress ?? (state === 'running' ? undefined : savedProgress()),
    stopped: session?.stopped,
    other:
      running && running !== folderId
        ? { label: scanLabels.get(running) ?? running, progress: sessions.get(running)?.progress }
        : undefined,
  })
  resultsGrid.setEmptyReason(
    state !== 'idle' ? 'scanning' : records.size === 0 ? 'noData' : 'noMatch',
  )
}

/** Tóm tắt dữ liệu có sẵn từ những lần mở bảng trước. */
function savedProgress(): ScanProgress | undefined {
  if (records.size === 0) return undefined
  return {
    total: records.size,
    done: records.size,
    failed: 0,
    skipped: 0,
    folders: new Set([...records.values()].map((r) => r.folderPath)).size,
    visited: 0,
    unreadable: 0,
    failedFolders: [],
    listing: false,
  }
}

// --- Ảnh mẫu -------------------------------------------------------------

async function handleSampleFiles(files: File[]): Promise<void> {
  // Thả ảnh từ cửa sổ khác vào không làm bảng nhận focus, nên phải tự hỏi lại
  // thư mục đang mở: tìm nhầm trong thư mục cũ thì ra kết quả sai mà không hay.
  await syncFolder()
  if (!folderId) return showError('Hãy mở thư mục ảnh trên Drive trước rồi thả ảnh khách vào.')
  const target = folderId
  const { samples } = sessionOf(target)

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

    // Đã có mặt khách là chắc chắn cần tìm ở đây: quét ngay, khỏi chờ ai bấm.
    if (Date.now() - sessionOf(target).scannedAt > FRESH_MS) requestScan(target)

    // Ảnh chỉ có đúng một mặt thì dùng luôn, không cần hỏi.
    for (const p of perFile) {
      if (p.faces.length !== 1) continue
      const face = p.faces[0]!
      samples.push({ embedding: face.embedding, thumbUrl: cropFaceToDataUrl(p.bitmap, face.box) })
    }
    // Người dùng đã sang thư mục khác: ảnh mẫu nằm chờ sẵn ở thư mục này.
    if (target !== folderId) return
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
  const { samples, threshold } = folderId
    ? sessionOf(folderId)
    : { samples: [], threshold: DEFAULT_THRESHOLD }
  samplePicker.showSamples(samples.map((s) => s.thumbUrl))

  if (samples.length === 0) {
    query = null
    resultsGrid.hide()
    return
  }

  query = buildQuery(samples.map((s) => s.embedding))
  resultsGrid.setThreshold(threshold)
  refreshResults()
  resultsGrid.show()
}

function refreshResults(sameGuest = false): void {
  if (!query || !folderId) return
  const matches = rank(query, [...records.values()], sessionOf(folderId).threshold)
  resultsGrid.render(matches, sameGuest)
}

// --- Tải xuống -----------------------------------------------------------

async function handleDownload(selected: Match[]): Promise<void> {
  if (selected.length === 0) return showError('Chưa chọn ảnh nào.')

  clearError()
  // Phải mở hộp chọn thư mục ngay trong cú bấm, trước mọi lệnh await: qua lúc
  // đó Chrome không cho mở nữa.
  const picking = pickFolder()
  const label = folderId ? sessionOf(folderId).label : ''
  const name = `${safeSegment(label) || 'FindFaceDrive'} - ${selected.length} ảnh`
  const onProgress = (done: number, total: number) =>
    resultsGrid.setDownloadLabel(`Đang tải ${done}/${total}...`)

  resultsGrid.setDownloading(true)
  try {
    const root = await picking
    if (root === 'cancelled') return resultsGrid.setDownloading(false)

    if (root) await saveToFolder(selected, withToken, root, name, onProgress)
    else await downloadAsZip(selected, withToken, name, onProgress)

    resultsGrid.setDownloadLabel(root ? `Đã lưu vào thư mục "${name}"` : 'Đã tải xong')
    setTimeout(() => resultsGrid.setDownloading(false), 4000)
  } catch (err) {
    showError(`Tải xuống: ${describe(err)}`)
    resultsGrid.setDownloading(false)
  }
}

/** Hộp chọn thư mục của Chrome. null nghĩa là không dùng được, phải lùi về ZIP. */
function pickFolder(): Promise<FileSystemDirectoryHandle | null | 'cancelled'> {
  const w = window as Window & {
    showDirectoryPicker?: (options: {
      id?: string
      mode?: 'read' | 'readwrite'
      startIn?: string
    }) => Promise<FileSystemDirectoryHandle>
  }
  if (!w.showDirectoryPicker) return Promise.resolve(null)
  return w
    .showDirectoryPicker({ id: 'findfacedrive', mode: 'readwrite', startIn: 'downloads' })
    .catch((err: unknown) =>
      err instanceof DOMException && err.name === 'AbortError' ? 'cancelled' : null,
    )
}

// --- Theo dõi folder đang mở --------------------------------------------

/**
 * Đọc folder từ chính tab Drive đang mở, thay vì chờ nút trên trang gửi sang.
 * Nhờ vậy panel luôn đúng dù người dùng mở nó bằng cách nào, và tự cập nhật
 * khi họ chuyển sang folder khác.
 *
 * Trả về null khi đang ở Drive nhưng không trong thư mục nào, undefined khi tab
 * không phải trang duyệt file của Drive (mở Zalo lấy ảnh mẫu chẳng hạn).
 *
 * Không cần quyền "tabs": host_permissions cho drive.google.com đã đủ để thấy
 * url và title của đúng những tab đó.
 */
async function readActiveDriveTab(): Promise<{ id: string; label: string } | null | undefined> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    if (!tab?.url?.startsWith('https://drive.google.com/drive/')) return undefined
    const id = parseFolderId(tab.url)
    return id ? { id, label: folderLabelFromTitle(tab.title) ?? id } : null
  } catch {
    return undefined
  }
}

async function setFolder(found: { id: string; label: string } | null): Promise<void> {
  const id = found?.id ?? null
  if (found) sessionOf(found.id).label = found.label
  scanPanel.setFolderLabel(found?.label ?? 'Chưa mở folder nào trên Drive')
  if (id === folderId) return

  if (folderId) sessionOf(folderId).unselected = resultsGrid.unselectedIds()
  folderId = id
  records = new Map()
  samplePicker.reset()
  sampleSection.hidden = id === null
  clearError()
  const { scanError } = id ? sessionOf(id) : {}
  if (scanError) showError(scanError)

  syncSamples()
  if (id) resultsGrid.restoreUnselected(sessionOf(id).unselected)
  await loadRecords()
}

async function syncFolder(): Promise<void> {
  const fromTab = await readActiveDriveTab()
  if (fromTab !== undefined) return setFolder(fromTab)

  // Tab đang xem không phải folder Drive: dùng lại folder nút đã gửi trước đó,
  // để người dùng chuyển tab đi chỗ khác mà panel không mất kết quả đang xem.
  const { activeFolderId } = await chrome.storage.session.get('activeFolderId')
  if (typeof activeFolderId === 'string' && !folderId) {
    await setFolder({ id: activeFolderId, label: activeFolderId })
  }
}

/**
 * Đổi theo ngay khi người dùng sang thư mục hay tab khác. Trước đây bảng chỉ cập
 * nhật khi được bấm vào, nên trong lúc đó nó hiện tên và dữ liệu thư mục cũ.
 *
 * Drive đổi địa chỉ trước rồi mới đổi tiêu đề, nên phải nghe cả hai, nếu không
 * tên thư mục trên bảng sẽ là tên thư mục trước đó.
 */
async function followDriveTab(): Promise<void> {
  // Mỗi cửa sổ Chrome có bảng riêng; tab của cửa sổ khác không liên quan.
  const { id: windowId } = await chrome.windows.getCurrent()

  chrome.tabs.onActivated.addListener((info) => {
    if (info.windowId === windowId) void syncFolder()
  })
  chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
    if (tab.active && tab.windowId === windowId && (change.url || change.title)) void syncFolder()
  })
}

// --- Khởi động -----------------------------------------------------------

/** Cập nhật phần thống kê phát hiện mặt từ dữ liệu đã quét. */
function refreshCoverage(): void {
  coverageSection.hidden = records.size === 0
  if (records.size === 0) return
  const c = computeCoverage([...records.values()])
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
  // Không theo dõi được tab thì bảng vẫn phải dùng được, chỉ là kém nhạy hơn.
  followDriveTab().catch((err) => console.error('[FindFaceDrive] không theo dõi được tab:', err))

  scanPanel.onScan(() => void handleScanClick())
  scanPanel.onStop(() => queue.stop())
  samplePicker.onFiles((files) => void handleSampleFiles(files))
  samplePicker.onRemoveSample((index) => {
    if (!folderId) return
    sessionOf(folderId).samples.splice(index, 1)
    syncSamples()
  })
  
// --- Xem ảnh to trên trang Drive ----------------------------------------

/** Nhớ theo ảnh chứ không theo vị trí: danh sách còn dài ra trong lúc quét. */
let previewId: string | null = null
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
  const blob = await fetchImageBlob(
    { id: fileId, name, mimeType: 'image/jpeg', modifiedTime: '' },
    withToken,
    DETECT_SIZE,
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

  previewId = m.fileId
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
    previewId = null
    showError(`Không mở được ảnh to: ${describe(err)}`)
  }
}

chrome.runtime.onMessage.addListener((msg: { type: string; delta?: number }) => {
  if (previewId === null) return
  const at = resultsGrid.items().findIndex((m) => m.fileId === previewId)

  if (msg.type === 'previewClosed') {
    previewId = null
  } else if (at < 0) {
    return // ảnh không còn trong kết quả
  } else if (msg.type === 'previewNav') {
    const next = at + (msg.delta ?? 0)
    if (next >= 0 && next < resultsGrid.items().length) void openPreview(next)
  } else if (msg.type === 'previewToggle') {
    const m = resultsGrid.items()[at]
    if (m) {
      resultsGrid.toggleSelect(m.fileId)
      void openPreview(at)
    }
  }
})

resultsGrid.onOpen((index) => void openPreview(index))

resultsGrid.onThresholdChange((value) => {
  if (!folderId) return
  sessionOf(folderId).threshold = value
  refreshResults(true)
})
  resultsGrid.onDownload((selected) => void handleDownload(selected))

  // Nếu engine không khởi tạo được thì báo ngay, đừng để người dùng bấm quét
  // rồi mới thấy lỗi sau vài phút.
  workerReady.catch((err) => showError(`Không khởi tạo được engine: ${describe(err)}`))
}

void init()
