/**
 * Sinh cặp khoá cố định cho extension, và tính ra ID mà Chrome sẽ gán.
 *
 * Vì sao cần: Chrome sinh ID của extension chưa đóng gói TỪ ĐƯỜNG DẪN thư mục.
 * Máy khác đặt ở chỗ khác thì ID khác, mà Client ID lại đăng ký theo đúng một
 * ID — nên gửi extension cho người khác là hỏng ngay ở bước đăng nhập. Nhét
 * khoá công khai vào manifest thì ID được tính từ khoá, giống nhau mọi máy.
 *
 * Chạy một lần rồi thôi. Lần sau gọi lại sẽ dùng khoá cũ, KHÔNG sinh khoá mới
 * — sinh khoá mới là đổi ID, là phải đi đăng ký lại Client ID.
 */
import { createHash, createPublicKey, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const KEY_DIR = 'keys'
const KEY_PATH = `${KEY_DIR}/extension-key.pem`

let privatePem

if (existsSync(KEY_PATH)) {
  privatePem = readFileSync(KEY_PATH, 'utf8')
  console.log(`Dùng lại khoá sẵn có: ${KEY_PATH}`)
} else {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  mkdirSync(KEY_DIR, { recursive: true })
  writeFileSync(KEY_PATH, privatePem)
  console.log(`Đã sinh khoá mới: ${KEY_PATH}`)
  console.log('GIỮ KỸ file này. Mất nó là mất luôn ID cố định.')
}

const der = createPublicKey(privatePem).export({ type: 'spki', format: 'der' })

// Chrome tính ID: SHA-256 của khoá công khai dạng DER, lấy 16 byte đầu, mỗi
// nửa byte đổi thành một chữ cái a–p (0 thành 'a', 15 thành 'p').
const hash = createHash('sha256').update(der).digest()
const id = [...hash.subarray(0, 16)]
  .flatMap((b) => [b >> 4, b & 15])
  .map((n) => String.fromCharCode(97 + n))
  .join('')

console.log()
console.log('key cho manifest:')
console.log(der.toString('base64'))
console.log()
console.log('ID extension sẽ là:')
console.log(id)
