import { writeFile, mkdir, access, stat } from 'node:fs/promises'
import { unzipSync } from 'fflate'

/**
 * buffalo_sc là gói gọn của InsightFace, chứa đúng hai model ta cần
 * (~14MB). Gói buffalo_s lớn hơn nhiều (~122MB) vì kèm cả model tuổi/giới
 * tính, 106 điểm mốc và 3D — những thứ dự án này không dùng tới.
 */
const URL_ZIP =
  'https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_sc.zip'
const OUT_DIR = 'public/models'
const NEEDED = ['det_500m.onnx', 'w600k_mbf.onnx']

async function exists(p) {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

const missing = []
for (const f of NEEDED) {
  if (!(await exists(`${OUT_DIR}/${f}`))) missing.push(f)
}
if (missing.length === 0) {
  console.log('Model đã có sẵn, bỏ qua.')
  process.exit(0)
}

await mkdir(OUT_DIR, { recursive: true })
console.log(`Đang tải buffalo_sc (~14MB) từ ${URL_ZIP} ...`)

const res = await fetch(URL_ZIP)
if (!res.ok) throw new Error(`Tải thất bại: HTTP ${res.status}`)
const zipBytes = new Uint8Array(await res.arrayBuffer())

// Giải nén bằng fflate thay vì gọi tar/unzip của hệ điều hành: GNU tar không
// đọc được zip, và không phải máy nào cũng có unzip.
const entries = unzipSync(zipBytes)

for (const want of NEEDED) {
  // Zip có thể đóng gói phẳng hoặc trong thư mục con, nên khớp theo tên file.
  const key = Object.keys(entries).find((k) => k.split('/').pop() === want)
  if (!key) {
    throw new Error(
      `Không tìm thấy ${want} trong gói. Nội dung: ${Object.keys(entries).join(', ')}`,
    )
  }
  await writeFile(`${OUT_DIR}/${want}`, entries[key])
  const { size } = await stat(`${OUT_DIR}/${want}`)
  console.log(`  ${want}  ${(size / 1024 / 1024).toFixed(1)}MB`)
}

console.log('Xong.')
