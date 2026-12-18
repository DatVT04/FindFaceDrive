import * as esbuild from 'esbuild'
import { cp, mkdir, readFile, writeFile, rm, readdir, access } from 'node:fs/promises'

const DIST = 'dist'
const watch = process.argv.includes('--watch')

async function exists(p) {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

if (!(await exists('public/models/det_500m.onnx'))) {
  console.error('Thiếu model. Chạy `npm run models` trước.')
  process.exit(1)
}

await rm(DIST, { recursive: true, force: true })
await mkdir(DIST, { recursive: true })

// Client ID là bí mật của từng người dùng, đọc từ .env.local (đã gitignore).
let clientId = 'CHUA_CAU_HINH'
// Client loại "Ứng dụng web" cho Brave/Edge/Cốc Cốc. Không có thì bản build chỉ
// đăng nhập được trên Google Chrome.
let webClientId = ''
if (await exists('.env.local')) {
  const env = await readFile('.env.local', 'utf8')
  clientId = env.match(/^OAUTH_CLIENT_ID=(.+)$/m)?.[1]?.trim() ?? clientId
  webClientId = env.match(/^OAUTH_WEB_CLIENT_ID=(.+)$/m)?.[1]?.trim() ?? ''
}
if (!webClientId) {
  console.warn('CẢNH BÁO: chưa có OAUTH_WEB_CLIENT_ID trong .env.local — bản này chỉ đăng nhập được trên Google Chrome.')
}
const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'))

if (clientId === 'CHUA_CAU_HINH') {
  // Bỏ hẳn khối oauth2 thay vì để giá trị giữ chỗ: Chrome kiểm tra client_id
  // lúc nạp và có thể từ chối cả extension với một thông báo khó hiểu. Không
  // có khối này thì extension nạp sạch — cần thế, vì phải nạp được mới lấy
  // được ID để đi tạo Client ID. Service worker sẽ báo hướng dẫn khi cần token.
  delete manifest.oauth2
  console.warn('CẢNH BÁO: chưa có OAUTH_CLIENT_ID trong .env.local — xem docs/setup-oauth.md')
  console.warn('         Extension vẫn nạp được; hãy nạp nó để lấy ID rồi quay lại bước này.')
} else {
  manifest.oauth2.client_id = clientId
}
await writeFile(`${DIST}/manifest.json`, JSON.stringify(manifest, null, 2))

const common = {
  bundle: true,
  target: 'chrome116',
  sourcemap: true,
  logLevel: 'warning',
  // Mặc định esbuild mã hoá mọi ký tự ngoài ASCII thành \uXXXX. Chạy vẫn đúng
  // nhưng file build không đọc được, nên không grep được chuỗi tiếng Việt để
  // kiểm tra xem bản đang chạy có phải bản mới không.
  charset: 'utf8',
}

// Content script phải là một file duy nhất, không phải ES module — Chrome nạp
// nó vào trang chủ nhà nên không có cơ chế import.
const builds = [
  {
    entryPoints: ['src/background/service-worker.ts'],
    outfile: `${DIST}/background/service-worker.js`,
    format: 'esm',
    define: { __WEB_CLIENT_ID__: JSON.stringify(webClientId) },
  },
  {
    entryPoints: ['src/content/drive-inject.ts'],
    outfile: `${DIST}/content/drive-inject.js`,
    format: 'iife',
  },
  {
    entryPoints: ['src/sidepanel/main.ts'],
    outfile: `${DIST}/sidepanel/main.js`,
    format: 'esm',
  },
  {
    entryPoints: ['src/engine/face-worker.ts'],
    outfile: `${DIST}/sidepanel/face-worker.js`,
    format: 'esm',
  },
  // Trang hiệu chỉnh ngưỡng: công cụ phát triển, không phải một phần của
  // luồng dùng thường ngày, nhưng cần có trong gói để mở được bằng URL.
  {
    entryPoints: ['src/calibrate.ts'],
    outfile: `${DIST}/calibrate.js`,
    format: 'esm',
  },
]

for (const b of builds) {
  const ctx = await esbuild.context({ ...common, ...b })
  if (watch) {
    await ctx.watch()
  } else {
    await ctx.rebuild()
    await ctx.dispose()
  }
}

await cp('src/calibrate.html', `${DIST}/calibrate.html`)
await cp('src/sidepanel/index.html', `${DIST}/sidepanel/index.html`)
await cp('src/sidepanel/styles.css', `${DIST}/sidepanel/styles.css`)
await cp('public/models', `${DIST}/models`, { recursive: true })

// onnxruntime-web nạp phần runtime WASM lúc chạy; CSP của extension chặn CDN
// nên phải kèm sẵn trong gói và trỏ env.wasm.wasmPaths vào đây.
//
// Chỉ copy đúng những file bundle thực sự gọi tên, đọc trực tiếp từ bundle
// vừa dựng xong. Thư mục dist của ORT chứa 4 biến thể WASM (~81MB tổng) mà
// ta chỉ dùng một; và biến thể nào được dùng thì thay đổi theo phiên bản ORT
// — hard-code tên file sẽ âm thầm ship sai file sau một lần nâng cấp.
await mkdir(`${DIST}/ort`, { recursive: true })
const ortDist = 'node_modules/onnxruntime-web/dist'
const workerCode = await readFile(`${DIST}/sidepanel/face-worker.js`, 'utf8')
const needed = [...new Set(workerCode.match(/ort-wasm[a-z.-]*\.(?:wasm|mjs)/g) ?? [])]

if (needed.length === 0) {
  throw new Error(
    'Không tìm thấy tham chiếu runtime WASM nào trong bundle. ' +
      'onnxruntime-web có thể đã đổi cách nạp — kiểm tra lại trước khi ship.',
  )
}

const available = new Set(await readdir(ortDist))
for (const f of needed) {
  if (!available.has(f)) throw new Error(`Bundle cần ${f} nhưng onnxruntime-web không có file này.`)
  await cp(`${ortDist}/${f}`, `${DIST}/ort/${f}`)
}
console.log(`Runtime WASM: ${needed.join(', ')}`)

console.log(watch ? 'Đang theo dõi thay đổi...' : 'Build xong -> dist/')
