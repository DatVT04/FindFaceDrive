/**
 * Đóng gói dist/ thành một file zip để gửi cho người khác.
 *
 * Người nhận giải nén rồi Load unpacked là chạy — không phải cài Node, không
 * phải build, không phải đụng gì tới Google Cloud. Client ID đã nằm sẵn trong
 * manifest và ID extension đã được ghim cố định bằng trường "key", nên nó chạy
 * giống hệt nhau trên mọi máy.
 */
import { zipSync } from 'fflate'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'))

if (!manifest.oauth2?.client_id) {
  console.error('dist/manifest.json chưa có Client ID. Chạy npm run build trước.')
  process.exit(1)
}
if (!manifest.key) {
  console.error(
    'dist/manifest.json chưa có trường "key". Thiếu nó thì ID extension đổi\n' +
      'theo từng máy và người nhận sẽ không đăng nhập được. Chạy node scripts/gen-key.mjs.',
  )
  process.exit(1)
}

const files = {}
let bytes = 0

function walk(dir, prefix = '') {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (statSync(full).isDirectory()) walk(full, rel)
    else if (!name.endsWith('.map')) {
      // Bỏ source map: chỉ dùng để gỡ lỗi, mà chúng chiếm phần lớn dung lượng.
      const data = readFileSync(full)
      files[rel] = data
      bytes += data.length
    }
  }
}

walk('dist')

const out = `FindFaceDrive-v${manifest.version}.zip`
writeFileSync(out, zipSync(files, { level: 6 }))

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`
console.log(`Đã tạo ${out}`)
console.log(`  ${Object.keys(files).length} file, ${mb(bytes)} trước nén, ${mb(statSync(out).size)} sau nén`)
console.log()
console.log('Gửi file này kèm docs/chia-se.md cho người nhận.')
console.log('Nhớ thêm email của họ vào Test users trước, nếu không họ sẽ gặp access_denied.')
