import { initEngine, detectAndEmbed } from './engine/engine'
import { buildQuery, cosine, labelFromPath } from './core/matcher'
import type { DetectedFace } from './shared/types'

/** Hoạt động cả khi mở như trang của extension lẫn khi phục vụ qua http. */
const BASE_URL =
  typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('') : './'

const $ = (id: string) => document.getElementById(id)!

let ready: Promise<void> | null = null
function engineReady(): Promise<void> {
  ready ??= initEngine(BASE_URL)
  return ready
}

function describe(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err)
}

// --- 1. Kiểm tra engine --------------------------------------------------

$('selftest').addEventListener('click', async () => {
  const out = $('selftest-out')
  const btn = $('selftest') as HTMLButtonElement
  btn.disabled = true
  const log: string[] = []

  try {
    log.push(`Base URL: ${BASE_URL}`)
    log.push(`WebGPU: ${'gpu' in navigator ? 'có' : 'không có, dùng WASM'}`)

    let t = performance.now()
    await engineReady()
    log.push(`✓ Nạp 2 model: ${Math.round(performance.now() - t)}ms`)

    // Ảnh trắng không có mặt nào. Mục đích là chạy hết đường ống suy luận và
    // giải mã đầu ra — kết quả đúng phải là 0 khuôn mặt, không phải lỗi.
    const canvas = new OffscreenCanvas(1024, 768)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#cccccc'
    ctx.fillRect(0, 0, 1024, 768)
    const blank = await createImageBitmap(canvas)

    // Lần chạy đầu gồm cả biên dịch shader WebGPU nên chậm hơn hẳn. Lấy nó
    // để ước tính thời gian quét 1000 ảnh sẽ ra con số sai lệch nhiều lần,
    // nên đo riêng lần nguội và trung bình các lần đã nóng máy.
    const times: number[] = []
    let faces: DetectedFace[] = []
    for (let i = 0; i < 5; i++) {
      t = performance.now()
      faces = await detectAndEmbed(blank)
      times.push(performance.now() - t)
    }
    const cold = Math.round(times[0]!)
    const warm = times.slice(1).reduce((a, b) => a + b, 0) / (times.length - 1)

    log.push(`✓ Suy luận: lần đầu ${cold}ms, sau đó ~${Math.round(warm)}ms/ảnh`)
    log.push(`  Tìm thấy ${faces.length} mặt trên ảnh trống (đúng phải là 0)`)
    log.push('')
    // Ảnh trống là trường hợp nhẹ nhất: không có mặt nào nên bỏ qua hẳn bước
    // trích đặc trưng. Ảnh thật có 1-5 mặt sẽ chậm hơn, nên nhân hệ số dự phòng.
    const perPhoto = warm * 1.6
    log.push(
      `Ước tính quét 1000 ảnh: ~${((perPhoto * 1000) / 6 / 1000 / 60).toFixed(1)} phút ` +
        '(6 luồng song song, đã tính dự phòng cho ảnh có nhiều mặt)',
    )
    log.push('Con số thật phụ thuộc tốc độ mạng khi tải ảnh về, thường là yếu tố quyết định.')
    log.push('')
    log.push(faces.length === 0 ? '✓ ENGINE HOẠT ĐỘNG' : '✗ Bất thường: ảnh trống mà ra mặt')
  } catch (err) {
    log.push(`✗ THẤT BẠI: ${describe(err)}`)
  }

  out.textContent = log.join('\n')
  out.className = log.some((l) => l.startsWith('✗')) ? 'bad' : 'ok'
  btn.disabled = false
})

// --- 1b. Kiểm tra chạy song song -----------------------------------------

$('concurrency').addEventListener('click', async () => {
  const out = $('concurrency-out')
  const btn = $('concurrency') as HTMLButtonElement
  btn.disabled = true
  out.className = ''
  out.textContent = 'Đang chạy 6 lời gọi song song, chờ tối đa 30 giây...'

  try {
    await engineReady()

    const canvas = new OffscreenCanvas(1024, 768)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#cccccc'
    ctx.fillRect(0, 0, 1024, 768)

    // Chạy tuần tự trước để lấy mốc so sánh: biết một lời gọi mất bao lâu thì
    // mới nói được sáu lời gọi là "chậm" hay là "treo".
    let t = performance.now()
    await detectAndEmbed(await createImageBitmap(canvas))
    const single = performance.now() - t

    const bitmaps = await Promise.all(
      Array.from({ length: 6 }, () => createImageBitmap(canvas)),
    )

    t = performance.now()
    const race = await Promise.race([
      Promise.all(bitmaps.map((b) => detectAndEmbed(b))).then(() => 'xong'),
      new Promise((r) => setTimeout(() => r('treo'), 30_000)),
    ])
    const parallel = performance.now() - t

    if (race === 'treo') {
      out.className = 'bad'
      out.textContent = [
        `Một lời gọi đơn lẻ: ${Math.round(single)}ms`,
        `Sáu lời gọi song song: KHÔNG XONG sau 30 giây`,
        '',
        '✗ ENGINE KHÔNG CHỊU ĐƯỢC LỜI GỌI SONG SONG.',
        'Phải xếp hàng cho chạy lần lượt thì quét folder mới hoạt động.',
      ].join('\n')
    } else {
      out.className = 'ok'
      out.textContent = [
        `Một lời gọi đơn lẻ: ${Math.round(single)}ms`,
        `Sáu lời gọi song song: ${Math.round(parallel)}ms`,
        '',
        '✓ Engine chịu được lời gọi song song.',
      ].join('\n')
    }
  } catch (err) {
    out.className = 'bad'
    out.textContent = `✗ Lỗi: ${describe(err)}`
  }

  btn.disabled = false
})

// --- 2. So hai ảnh -------------------------------------------------------

function cropToDataUrl(bitmap: ImageBitmap, box: DetectedFace['box']): string {
  const [x1, y1, x2, y2] = box
  const pad = (x2 - x1) * 0.2
  const sx = Math.max(0, x1 - pad)
  const sy = Math.max(0, y1 - pad)
  const c = document.createElement('canvas')
  c.width = c.height = 112
  c.getContext('2d')!.drawImage(
    bitmap,
    sx,
    sy,
    Math.min(bitmap.width - sx, x2 - x1 + pad * 2),
    Math.min(bitmap.height - sy, y2 - y1 + pad * 2),
    0,
    0,
    112,
    112,
  )
  return c.toDataURL('image/jpeg', 0.9)
}

$('pair-input').addEventListener('change', async (e) => {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  const out = $('pair-out')
  const gallery = $('pair-faces')
  gallery.replaceChildren()
  out.textContent = 'Đang xử lý...'

  try {
    await engineReady()
    const log: string[] = []
    const perFile: DetectedFace[][] = []

    for (const f of files) {
      const bitmap = await createImageBitmap(f)
      const faces = await detectAndEmbed(bitmap)
      perFile.push(faces)
      log.push(`${f.name}: ${faces.length} mặt` + (faces.length ? ` (tin cậy ${faces.map((x) => x.detScore.toFixed(2)).join(', ')})` : ''))
      for (const face of faces) {
        const img = new Image()
        img.src = cropToDataUrl(bitmap, face.box)
        img.title = `${f.name} — tin cậy ${face.detScore.toFixed(2)}`
        gallery.appendChild(img)
      }
      bitmap.close()
    }

    const all = perFile.flat()
    if (all.length >= 2) {
      log.push('')
      log.push('Độ giống từng cặp (cosine):')
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const s = cosine(all[i]!.embedding, all[j]!.embedding)
          const verdict = s >= 0.5 ? 'chắc chắn cùng người' : s >= 0.35 ? 'có thể cùng người' : 'khác người'
          log.push(`  mặt ${i + 1} ↔ mặt ${j + 1}: ${s.toFixed(3)}  (${verdict})`)
        }
      }
    }

    out.textContent = log.join('\n')
  } catch (err) {
    out.textContent = `Lỗi: ${describe(err)}`
  }
})

// --- 3. Hiệu chỉnh ngưỡng ------------------------------------------------

interface Score {
  score: number
  positive: boolean
}

$('calib-input').addEventListener('change', async (e) => {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  const out = $('calib-out')
  out.textContent = 'Đang xử lý...'

  try {
    await engineReady()
    const log: string[] = []

    const sampleFiles = files.filter((f) => f.webkitRelativePath.includes('/mau/'))
    const testFiles = files.filter((f) => f.webkitRelativePath.includes('/kiemtra/'))

    if (sampleFiles.length === 0 || testFiles.length === 0) {
      out.textContent =
        'Không tìm thấy thư mục con mau/ và kiemtra/. Kiểm tra lại cấu trúc thư mục.'
      return
    }

    // Ảnh mẫu: mỗi file một khách, phải đúng một khuôn mặt.
    const samples = new Map<string, Float32Array>()
    for (const f of sampleFiles) {
      const bitmap = await createImageBitmap(f)
      const faces = await detectAndEmbed(bitmap)
      bitmap.close()
      const label = f.name.replace(/\.[^.]+$/, '')
      if (faces.length !== 1) {
        log.push(`BỎ QUA mẫu ${f.name}: có ${faces.length} mặt, cần đúng 1`)
        continue
      }
      samples.set(label, buildQuery([faces[0]!.embedding]))
    }
    log.push(`Đã nạp ${samples.size} ảnh mẫu: ${[...samples.keys()].join(', ')}`)

    // Ảnh kiểm tra: nhãn là phần tên trước dấu gạch dưới đầu tiên.
    const scores: Score[] = []
    let noFace = 0
    for (const f of testFiles) {
      const label = labelFromPath(f.webkitRelativePath)
      const bitmap = await createImageBitmap(f)
      const faces = await detectAndEmbed(bitmap)
      bitmap.close()
      if (faces.length === 0) noFace++

      for (const [name, query] of samples) {
        const best = faces.length
          ? Math.max(...faces.map((fa) => cosine(query, fa.embedding)))
          : -1
        scores.push({ score: best, positive: label === name })
      }
    }

    const positives = scores.filter((s) => s.positive).length
    log.push(`Đã chấm ${testFiles.length} ảnh kiểm tra (${noFace} ảnh không có mặt nào)`)
    log.push(`Số cặp đúng: ${positives}, số cặp sai: ${scores.length - positives}`)

    if (positives === 0) {
      log.push('')
      log.push('KHÔNG CÓ CẶP ĐÚNG NÀO. Kiểm tra quy ước đặt tên: tên ảnh kiểm tra')
      log.push('phải bắt đầu bằng đúng tên file ảnh mẫu, ví dụ khach1_001.jpg ứng với mau/khach1.jpg')
      out.textContent = log.join('\n')
      return
    }

    // Dựng bảng precision/recall theo ngưỡng.
    const rows: { t: number; p: number; r: number; f1: number }[] = []
    for (let t = 0.2; t <= 0.6001; t += 0.01) {
      const tp = scores.filter((s) => s.score >= t && s.positive).length
      const fp = scores.filter((s) => s.score >= t && !s.positive).length
      const fn = scores.filter((s) => s.score < t && s.positive).length
      const p = tp + fp === 0 ? 0 : tp / (tp + fp)
      const r = tp + fn === 0 ? 0 : tp / (tp + fn)
      rows.push({ t, p, r, f1: p + r === 0 ? 0 : (2 * p * r) / (p + r) })
    }

    // Tiêu chí đã thống nhất trong spec: ưu tiên recall — sót ảnh của khách là
    // hỏng việc, còn thừa vài ảnh sai thì nhìn lưới loại ngay được.
    const highRecall = rows.filter((r) => r.r >= 0.95 && r.p >= 0.5)
    const best = highRecall.length
      ? highRecall[highRecall.length - 1]!
      : rows.reduce((a, b) => (b.f1 > a.f1 ? b : a))

    log.push('')
    log.push('ngưỡng  precision  recall     F1')
    for (const r of rows) {
      const mark = r === best ? ' <== ĐỀ XUẤT' : ''
      log.push(
        `  ${r.t.toFixed(2)}      ${r.p.toFixed(3)}   ${r.r.toFixed(3)}  ${r.f1.toFixed(3)}${mark}`,
      )
    }
    log.push('')
    log.push(`Đặt DEFAULT_THRESHOLD = ${best.t.toFixed(2)} trong src/core/matcher.ts`)
    log.push(`(precision ${best.p.toFixed(3)}, recall ${best.r.toFixed(3)})`)
    if (!highRecall.length) {
      log.push('')
      log.push('LƯU Ý: không có ngưỡng nào đạt recall ≥ 0.95 với precision ≥ 0.5.')
      log.push('Đã chọn theo F1 cao nhất. Có thể cần model lớn hơn hoặc ảnh mẫu rõ hơn.')
    }

    out.textContent = log.join('\n')
  } catch (err) {
    out.textContent = `Lỗi: ${describe(err)}`
  }
})
