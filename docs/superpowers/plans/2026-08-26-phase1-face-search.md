# FindFaceDrive Giai đoạn 1 — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extension Chrome cho phép mở một folder Google Drive, thả 1–2 ảnh mẫu của một khách, và nhận về danh sách ảnh có mặt khách đó để tải xuống dạng ZIP.

**Architecture:** Toàn bộ nhận diện chạy local trong trình duyệt bằng onnxruntime-web với model InsightFace `buffalo_s`. Folder được quét một lần, embedding 512 chiều của từng khuôn mặt lưu vào IndexedDB theo `fileId`; từ đó việc tìm một khách chỉ còn là phép so cosine trong bộ nhớ. Giao diện nằm ở side panel (không phải popup) để tiến trình quét vài phút không bị giết khi người dùng bấm ra ngoài.

**Tech Stack:** TypeScript, esbuild (build script tự viết), Vitest + fake-indexeddb (test), onnxruntime-web (chạy model), fflate (ZIP), Chrome Extension Manifest V3.

**Spec:** `docs/superpowers/specs/2026-08-26-findfacedrive-design.md`

---

## Cấu trúc file

Nguyên tắc: logic thuần tuý (không phụ thuộc DOM/mạng/Chrome API) được tách ra file riêng để test được bằng Vitest chạy trong Node. Những chỗ buộc phải đụng Chrome API thì giữ mỏng nhất có thể.

```
FindFaceDrive/
├── package.json                    npm scripts, deps
├── tsconfig.json
├── vitest.config.ts
├── .env.example                    mẫu cho VITE_OAUTH_CLIENT_ID
├── .gitignore
├── scripts/
│   ├── build.mjs                   esbuild: 4 entry + copy tài nguyên tĩnh
│   └── fetch-models.mjs            tải buffalo_s từ GitHub release
├── src/
│   ├── manifest.json               bản mẫu; build script chèn client_id
│   ├── shared/
│   │   ├── types.ts                DriveFile, DetectedFace, PhotoRecord, Match
│   │   └── concurrency.ts          mapWithLimit, retryWithBackoff   [thuần]
│   ├── core/
│   │   ├── drive-urls.ts           dựng/viết lại URL ảnh            [thuần]
│   │   ├── drive-client.ts         gọi Drive REST API v3
│   │   ├── cache.ts                IndexedDB
│   │   ├── matcher.ts              cosine, gộp mẫu, xếp hạng        [thuần]
│   │   ├── scanner.ts              điều phối quét, resume
│   │   ├── auth.ts                 xin token từ service worker
│   │   └── zip.ts                  đóng gói ZIP + tải xuống
│   ├── engine/
│   │   ├── align.ts                biến đổi tương tự Umeyama        [thuần]
│   │   ├── scrfd.ts                giải mã đầu ra + NMS             [thuần]
│   │   ├── engine.ts               quản lý phiên ORT
│   │   └── face-worker.ts          entry của Web Worker
│   ├── background/
│   │   └── service-worker.ts       môi giới token OAuth
│   ├── content/
│   │   ├── folder-id.ts            trích folderId từ URL            [thuần]
│   │   └── drive-inject.ts         chèn nút vào giao diện Drive
│   └── sidepanel/
│       ├── index.html
│       ├── main.ts                 khởi tạo + nối các phần
│       ├── styles.css
│       └── ui/
│           ├── scan-panel.ts       nút quét + thanh tiến độ
│           ├── sample-picker.ts    vùng thả ảnh mẫu + chọn mặt
│           └── results-grid.ts     lưới kết quả + thanh trượt
├── tests/
│   ├── concurrency.test.ts
│   ├── drive-urls.test.ts
│   ├── drive-client.test.ts
│   ├── matcher.test.ts
│   ├── cache.test.ts
│   ├── align.test.ts
│   ├── scrfd.test.ts
│   ├── scanner.test.ts
│   └── folder-id.test.ts
└── docs/
    └── setup-oauth.md              hướng dẫn tạo OAuth Client ID
```

---

### Task 1: Dựng khung dự án

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.example`
- Create: `src/shared/types.ts`
- Test: `tests/smoke.test.ts`

- [ ] **Step 1: Tạo `package.json`**

```json
{
  "name": "findfacedrive",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node scripts/build.mjs",
    "models": "node scripts/fetch-models.mjs",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "fflate": "^0.8.2",
    "onnxruntime-web": "^1.20.1"
  },
  "devDependencies": {
    "@types/chrome": "^0.0.287",
    "esbuild": "^0.24.0",
    "fake-indexeddb": "^6.0.0",
    "typescript": "^5.7.2",
    "vitest": "^2.1.8"
  }
}
```

- [ ] **Step 2: Tạo `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable", "WebWorker"],
    "types": ["chrome", "vitest/globals"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true
  },
  "include": ["src", "tests", "scripts"]
}
```

- [ ] **Step 3: Tạo `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
```

- [ ] **Step 4: Tạo `.gitignore`**

```
node_modules/
dist/
public/models/
.env.local
*.zip
```

- [ ] **Step 5: Tạo `.env.example`**

```
# Sao chép file này thành .env.local rồi điền Client ID của bạn.
# Cách lấy: xem docs/setup-oauth.md
OAUTH_CLIENT_ID=xxxxxxxxxxxx.apps.googleusercontent.com
```

- [ ] **Step 6: Tạo `src/shared/types.ts`**

Đây là các kiểu dùng chung xuyên suốt mọi task sau. Tên trường ở đây là chuẩn, các task sau phải khớp chính xác.

```ts
export interface DriveFile {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  thumbnailLink?: string
}

/** Một khuôn mặt vừa được engine phát hiện, kèm vector đặc trưng. */
export interface DetectedFace {
  /** [x1, y1, x2, y2] theo toạ độ pixel của ảnh gốc đưa vào. */
  box: [number, number, number, number]
  /** 5 điểm mốc: mắt trái, mắt phải, mũi, khoé miệng trái, khoé miệng phải. */
  landmarks: [number, number][]
  detScore: number
  /** 512 chiều, đã chuẩn hoá L2. */
  embedding: Float32Array
}

/** Khuôn mặt ở dạng lưu trong IndexedDB (bỏ landmarks cho gọn). */
export interface StoredFace {
  box: [number, number, number, number]
  detScore: number
  embedding: Float32Array
}

export interface PhotoRecord {
  fileId: string
  folderId: string
  name: string
  modifiedTime: string
  faces: StoredFace[]
  engineVersion: string
  scannedAt: number
}

export interface Match {
  fileId: string
  name: string
  /** Cosine similarity cao nhất trong số các mặt của ảnh này. */
  score: number
  box: [number, number, number, number]
}

/** Phiên bản engine. Đổi giá trị này là toàn bộ cache cũ bị coi như chưa quét. */
export const ENGINE_VERSION = 'buffalo_s@1'
```

- [ ] **Step 7: Viết test khói cho `tests/smoke.test.ts`**

```ts
import { describe, it, expect } from 'vitest'
import { ENGINE_VERSION } from '../src/shared/types'

describe('khung dự án', () => {
  it('import được module dùng chung', () => {
    expect(ENGINE_VERSION).toBe('buffalo_s@1')
  })
})
```

- [ ] **Step 8: Cài dependency và chạy test**

Run: `npm install && npm test`
Expected: PASS, 1 test.

- [ ] **Step 9: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore .env.example src/shared/types.ts tests/smoke.test.ts
git commit -m "chore: dựng khung dự án TypeScript + Vitest"
```

---

### Task 2: Tiện ích chạy song song và thử lại

Quét 1000 ảnh cần giới hạn số request đồng thời (Drive sẽ chặn nếu bắn hết một lúc) và cần lùi-thử-lại khi bị chặn. Hai hàm này thuần tuý nên test được dễ.

**Files:**
- Create: `src/shared/concurrency.ts`
- Test: `tests/concurrency.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect, vi } from 'vitest'
import { mapWithLimit, retryWithBackoff } from '../src/shared/concurrency'

describe('mapWithLimit', () => {
  it('không bao giờ chạy quá số lượng cho phép cùng lúc', async () => {
    let running = 0
    let maxRunning = 0
    const items = [1, 2, 3, 4, 5, 6, 7, 8]

    await mapWithLimit(items, 3, async (n) => {
      running++
      maxRunning = Math.max(maxRunning, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return n * 2
    })

    expect(maxRunning).toBeLessThanOrEqual(3)
  })

  it('gọi callback đúng một lần cho mỗi phần tử', async () => {
    const seen: number[] = []
    await mapWithLimit([1, 2, 3], 2, async (n) => {
      seen.push(n)
    })
    expect(seen.sort()).toEqual([1, 2, 3])
  })

  it('một phần tử lỗi không làm dừng các phần tử còn lại', async () => {
    const done: number[] = []
    await mapWithLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('hỏng')
      done.push(n)
    })
    expect(done.sort()).toEqual([1, 3])
  })

  it('dừng sớm khi signal bị abort', async () => {
    const ac = new AbortController()
    const done: number[] = []
    const p = mapWithLimit([1, 2, 3, 4, 5, 6], 1, async (n) => {
      done.push(n)
      if (n === 2) ac.abort()
      await new Promise((r) => setTimeout(r, 1))
    }, ac.signal)
    await p
    expect(done.length).toBeLessThan(6)
  })
})

describe('retryWithBackoff', () => {
  it('trả kết quả ngay nếu lần đầu đã thành công', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    await expect(retryWithBackoff(fn, 3, 1)).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('thử lại rồi thành công', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('lần 1'))
      .mockRejectedValueOnce(new Error('lần 2'))
      .mockResolvedValue('ok')
    await expect(retryWithBackoff(fn, 5, 1)).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('ném lỗi cuối cùng sau khi hết số lần thử', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('luôn hỏng'))
    await expect(retryWithBackoff(fn, 3, 1)).rejects.toThrow('luôn hỏng')
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/concurrency.test.ts`
Expected: FAIL — không resolve được `../src/shared/concurrency`.

- [ ] **Step 3: Viết `src/shared/concurrency.ts`**

```ts
/**
 * Chạy `fn` trên từng phần tử, tối đa `limit` phần tử cùng lúc.
 * Lỗi ở một phần tử được nuốt (đã ghi nhận ở tầng gọi) để mẻ quét không bị dừng.
 */
export async function mapWithLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<unknown>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0

  async function worker(): Promise<void> {
    while (true) {
      if (signal?.aborted) return
      const i = next++
      if (i >= items.length) return
      try {
        await fn(items[i]!, i)
      } catch {
        // Bỏ qua: tầng gọi tự đếm lỗi qua callback của nó.
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker)
  await Promise.all(workers)
}

/** Thử lại với thời gian chờ tăng gấp đôi mỗi lần: baseMs, 2x, 4x, ... */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  attempts = 5,
  baseMs = 300,
): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseMs * 2 ** i))
      }
    }
  }
  throw lastError
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/concurrency.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/shared/concurrency.ts tests/concurrency.test.ts
git commit -m "feat: tiện ích chạy song song có giới hạn và thử lại có lùi"
```

---

### Task 3: Dựng URL ảnh của Drive

Đây là chỗ quyết định hiệu năng: dùng ảnh 1024px (~100KB) để nhận diện thay vì ảnh gốc (~5MB). Logic viết lại URL là thuần tuý nên tách riêng và test kỹ.

**Files:**
- Create: `src/core/drive-urls.ts`
- Test: `tests/drive-urls.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect } from 'vitest'
import {
  resizeThumbnailLink,
  fallbackThumbnailUrl,
  gridThumbnailUrl,
  originalMediaUrl,
} from '../src/core/drive-urls'

describe('resizeThumbnailLink', () => {
  it('thay hậu tố =s220 thành kích thước mong muốn', () => {
    const link = 'https://lh3.googleusercontent.com/abc123=s220'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('thay được cả hậu tố dạng =w200-h150', () => {
    const link = 'https://lh3.googleusercontent.com/abc123=w200-h150'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('gắn thêm hậu tố nếu URL chưa có', () => {
    const link = 'https://lh3.googleusercontent.com/abc123'
    expect(resizeThumbnailLink(link, 1024)).toBe(
      'https://lh3.googleusercontent.com/abc123=s1024',
    )
  })

  it('trả về null khi không có link', () => {
    expect(resizeThumbnailLink(undefined, 1024)).toBeNull()
  })
})

describe('các URL dự phòng', () => {
  it('fallbackThumbnailUrl dựng đúng URL thumbnail của Drive', () => {
    expect(fallbackThumbnailUrl('FILE1', 1024)).toBe(
      'https://drive.google.com/thumbnail?id=FILE1&sz=w1024',
    )
  })

  it('gridThumbnailUrl dùng cỡ nhỏ cho lưới kết quả', () => {
    expect(gridThumbnailUrl('FILE1')).toBe(
      'https://drive.google.com/thumbnail?id=FILE1&sz=w400',
    )
  })

  it('originalMediaUrl trỏ tới endpoint tải ảnh gốc', () => {
    expect(originalMediaUrl('FILE1')).toBe(
      'https://www.googleapis.com/drive/v3/files/FILE1?alt=media&supportsAllDrives=true',
    )
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/drive-urls.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/core/drive-urls.ts`**

```ts
/**
 * `thumbnailLink` do Drive API trả về có dạng
 *   https://lh3.googleusercontent.com/<token>=s220
 * Hậu tố cuối quy định kích thước. Thay nó để lấy bản lớn hơn mà không phải
 * tải ảnh gốc — đây là điểm mấu chốt về hiệu năng của cả extension.
 */
export function resizeThumbnailLink(
  link: string | undefined,
  size: number,
): string | null {
  if (!link) return null
  const eq = link.lastIndexOf('=')
  const slash = link.lastIndexOf('/')
  const base = eq > slash ? link.slice(0, eq) : link
  return `${base}=s${size}`
}

/** Dự phòng khi thumbnailLink hết hạn: endpoint này dùng cookie phiên đăng nhập. */
export function fallbackThumbnailUrl(fileId: string, size: number): string {
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w${size}`
}

/**
 * Ảnh hiển thị trong lưới kết quả. Dùng endpoint này thay vì thumbnailLink đã
 * lưu trong cache, vì thumbnailLink hết hạn sau vài giờ còn cái này thì không.
 */
export function gridThumbnailUrl(fileId: string): string {
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w400`
}

/** Ảnh gốc. Chỉ dùng khi người dùng bấm tải xuống. */
export function originalMediaUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/drive-urls.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/drive-urls.ts tests/drive-urls.test.ts
git commit -m "feat: dựng và viết lại URL ảnh của Drive"
```

---

### Task 4: Client gọi Drive API

**Files:**
- Create: `src/core/drive-client.ts`
- Test: `tests/drive-client.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { listImages, fetchImageBlob } from '../src/core/drive-client'
import type { DriveFile } from '../src/shared/types'

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

describe('listImages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('đi hết các trang và trả về mọi file', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          nextPageToken: 'T2',
          files: [{ id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z' }],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          files: [{ id: 'b', name: 'b.jpg', mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z' }],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const out: DriveFile[] = []
    for await (const f of listImages('FOLDER1', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.id)).toEqual(['a', 'b'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gắn token vào header Authorization', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ files: [] }))
    vi.stubGlobal('fetch', fetchMock)

    for await (const _ of listImages('FOLDER1', 'TOKEN')) { /* rỗng */ }

    const init = fetchMock.mock.calls[0][1]
    expect(init.headers.Authorization).toBe('Bearer TOKEN')
  })

  it('truyền pageToken của trang trước sang request tiếp theo', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ nextPageToken: 'T2', files: [] }))
      .mockResolvedValueOnce(jsonResponse({ files: [] }))
    vi.stubGlobal('fetch', fetchMock)

    for await (const _ of listImages('FOLDER1', 'TOKEN')) { /* rỗng */ }

    expect(fetchMock.mock.calls[1][0]).toContain('pageToken=T2')
  })

  it('lọc bỏ file HEIC và RAW', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          files: [
            { id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '' },
            { id: 'b', name: 'b.heic', mimeType: 'image/heic', modifiedTime: '' },
            { id: 'c', name: 'c.cr2', mimeType: 'image/x-canon-cr2', modifiedTime: '' },
            { id: 'd', name: 'd.png', mimeType: 'image/png', modifiedTime: '' },
          ],
        }),
      ),
    )

    const out: DriveFile[] = []
    for await (const f of listImages('FOLDER1', 'TOKEN')) out.push(f)

    expect(out.map((f) => f.id)).toEqual(['a', 'd'])
  })

  it('ném lỗi có mã trạng thái khi Drive trả về lỗi', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 403, text: async () => 'bị chặn' } as unknown as Response),
    )

    const iter = listImages('FOLDER1', 'TOKEN')
    await expect(iter.next()).rejects.toThrow('403')
  })
})

describe('fetchImageBlob', () => {
  it('dùng thumbnailLink đã đổi cỡ trước tiên', async () => {
    const blob = new Blob(['x'])
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => blob } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    const file: DriveFile = {
      id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '',
      thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220',
    }
    await fetchImageBlob(file, 'TOKEN', 1024)

    expect(fetchMock.mock.calls[0][0]).toBe('https://lh3.googleusercontent.com/abc=s1024')
  })

  it('lùi sang URL dự phòng khi link đầu tiên hỏng', async () => {
    const blob = new Blob(['x'])
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 } as unknown as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, blob: async () => blob } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    const file: DriveFile = {
      id: 'a', name: 'a.jpg', mimeType: 'image/jpeg', modifiedTime: '',
      thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220',
    }
    const result = await fetchImageBlob(file, 'TOKEN', 1024)

    expect(result).toBe(blob)
    expect(fetchMock.mock.calls[1][0]).toBe('https://drive.google.com/thumbnail?id=a&sz=w1024')
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/drive-client.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/core/drive-client.ts`**

```ts
import type { DriveFile } from '../shared/types'
import {
  resizeThumbnailLink,
  fallbackThumbnailUrl,
  originalMediaUrl,
} from './drive-urls'

const API = 'https://www.googleapis.com/drive/v3/files'

/** Chỉ những định dạng trình duyệt giải mã được. HEIC/RAW nằm ngoài phạm vi. */
const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/webp'])

export class DriveError extends Error {
  constructor(public status: number, message: string) {
    super(`Drive API ${status}: ${message}`)
  }
}

/**
 * Liệt kê ảnh trong folder. Trả về async iterable để tầng quét bắt đầu xử lý
 * ngay từ trang đầu thay vì chờ liệt kê xong cả nghìn file.
 */
export async function* listImages(
  folderId: string,
  token: string,
): AsyncGenerator<DriveFile> {
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and mimeType contains 'image/' and trashed=false`,
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,thumbnailLink)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      orderBy: 'name',
    })
    if (pageToken) params.set('pageToken', pageToken)

    const res = await fetch(`${API}?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) throw new DriveError(res.status, await res.text())

    const body = (await res.json()) as {
      nextPageToken?: string
      files?: DriveFile[]
    }

    for (const f of body.files ?? []) {
      if (SUPPORTED.has(f.mimeType)) yield f
    }
    pageToken = body.nextPageToken
  } while (pageToken)
}

/**
 * Tải ảnh ở cỡ vừa để nhận diện. Ba tầng dự phòng vì thumbnailLink của Drive
 * hết hạn sau vài giờ và đôi khi bị chặn CORS.
 */
export async function fetchImageBlob(
  file: DriveFile,
  token: string,
  size: number,
): Promise<Blob> {
  const candidates = [
    resizeThumbnailLink(file.thumbnailLink, size),
    fallbackThumbnailUrl(file.id, size),
    originalMediaUrl(file.id),
  ].filter((u): u is string => u !== null)

  let lastStatus = 0
  for (const url of candidates) {
    // Chỉ endpoint googleapis.com mới nhận Bearer token; hai cái kia dùng cookie.
    const init = url.startsWith(API)
      ? { headers: { Authorization: `Bearer ${token}` } }
      : {}
    const res = await fetch(url, init)
    if (res.ok) return res.blob()
    lastStatus = res.status
  }
  throw new DriveError(lastStatus, `không tải được ảnh ${file.name}`)
}

/** Ảnh gốc, chỉ gọi khi người dùng bấm tải xuống. */
export async function fetchOriginal(
  fileId: string,
  token: string,
): Promise<Blob> {
  const res = await fetch(originalMediaUrl(fileId), {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new DriveError(res.status, await res.text())
  return res.blob()
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/drive-client.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/drive-client.ts tests/drive-client.test.ts
git commit -m "feat: client Drive API với phân trang và dự phòng URL ảnh"
```

---

### Task 5: So khớp khuôn mặt

Trái tim của tính năng. Hoàn toàn thuần tuý nên test được rất kỹ — và phải kỹ, vì sai ở đây là kết quả sai âm thầm chứ không báo lỗi.

**Files:**
- Create: `src/core/matcher.ts`
- Test: `tests/matcher.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect } from 'vitest'
import { l2normalize, cosine, buildQuery, rank } from '../src/core/matcher'
import type { PhotoRecord, StoredFace } from '../src/shared/types'

function vec(...xs: number[]): Float32Array {
  return new Float32Array(xs)
}

function face(embedding: Float32Array, detScore = 0.9): StoredFace {
  return { box: [0, 0, 10, 10], detScore, embedding }
}

function record(fileId: string, faces: StoredFace[]): PhotoRecord {
  return {
    fileId,
    folderId: 'F',
    name: `${fileId}.jpg`,
    modifiedTime: '',
    faces,
    engineVersion: 'buffalo_s@1',
    scannedAt: 0,
  }
}

describe('l2normalize', () => {
  it('đưa độ dài vector về 1', () => {
    const v = l2normalize(vec(3, 4))
    expect(v[0]).toBeCloseTo(0.6, 6)
    expect(v[1]).toBeCloseTo(0.8, 6)
  })

  it('không chia cho 0 với vector rỗng', () => {
    const v = l2normalize(vec(0, 0))
    expect(v[0]).toBe(0)
    expect(v[1]).toBe(0)
  })
})

describe('cosine', () => {
  it('bằng 1 với hai vector giống hệt', () => {
    const a = l2normalize(vec(1, 2, 3))
    expect(cosine(a, a)).toBeCloseTo(1, 6)
  })

  it('bằng 0 với hai vector vuông góc', () => {
    expect(cosine(l2normalize(vec(1, 0)), l2normalize(vec(0, 1)))).toBeCloseTo(0, 6)
  })

  it('bằng -1 với hai vector ngược chiều', () => {
    expect(cosine(l2normalize(vec(1, 0)), l2normalize(vec(-1, 0)))).toBeCloseTo(-1, 6)
  })
})

describe('buildQuery', () => {
  it('trung bình nhiều vector rồi chuẩn hoá lại', () => {
    const q = buildQuery([l2normalize(vec(1, 0)), l2normalize(vec(0, 1))])
    expect(q[0]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(q[1]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('một vector duy nhất thì giữ nguyên', () => {
    const a = l2normalize(vec(1, 2, 2))
    const q = buildQuery([a])
    expect(cosine(q, a)).toBeCloseTo(1, 6)
  })

  it('ném lỗi khi không có vector nào', () => {
    expect(() => buildQuery([])).toThrow()
  })
})

describe('rank', () => {
  const target = l2normalize(vec(1, 0, 0))
  const other = l2normalize(vec(0, 1, 0))

  it('chỉ trả về ảnh đạt ngưỡng', () => {
    const records = [record('a', [face(target)]), record('b', [face(other)])]
    const out = rank(target, records, 0.5)
    expect(out.map((m) => m.fileId)).toEqual(['a'])
  })

  it('lấy điểm cao nhất trong các mặt của một ảnh nhóm', () => {
    const records = [record('nhom', [face(other), face(target), face(other)])]
    const out = rank(target, records, 0.5)
    expect(out).toHaveLength(1)
    expect(out[0]!.score).toBeCloseTo(1, 6)
  })

  it('trả về box của đúng khuôn mặt khớp nhất', () => {
    const matching: StoredFace = { box: [5, 6, 7, 8], detScore: 0.9, embedding: target }
    const records = [record('nhom', [face(other), matching])]
    const out = rank(target, records, 0.5)
    expect(out[0]!.box).toEqual([5, 6, 7, 8])
  })

  it('sắp xếp giảm dần theo điểm', () => {
    const mid = l2normalize(vec(1, 1, 0))
    const records = [record('a', [face(mid)]), record('b', [face(target)])]
    const out = rank(target, records, 0.5)
    expect(out.map((m) => m.fileId)).toEqual(['b', 'a'])
  })

  it('bỏ qua ảnh không có khuôn mặt nào', () => {
    const records = [record('trong', [])]
    expect(rank(target, records, 0.0)).toEqual([])
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/matcher.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/core/matcher.ts`**

```ts
import type { Match, PhotoRecord } from '../shared/types'

/**
 * Ngưỡng mặc định. GIÁ TRỊ TẠM — phải hiệu chỉnh bằng dữ liệu thật ở Task 18
 * trước khi coi là xong. Đặt ngưỡng theo lý thuyết cho ảnh sự kiện thường lệch.
 */
export const DEFAULT_THRESHOLD = 0.35

export function l2normalize(v: Float32Array): Float32Array {
  let sum = 0
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!
  const norm = Math.sqrt(sum)
  const out = new Float32Array(v.length)
  if (norm === 0) return out
  for (let i = 0; i < v.length; i++) out[i] = v[i]! / norm
  return out
}

/** Với vector đã chuẩn hoá L2, cosine rút gọn thành tích vô hướng. */
export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!
  return dot
}

/**
 * Gộp nhiều vector mẫu thành một vector truy vấn.
 * Trung bình rồi chuẩn hoá lại: nhiễu của từng ảnh triệt tiêu nhau, đặc trưng
 * chung của người đó được giữ lại. Nhiều ảnh mẫu ổn định hơn hẳn một ảnh.
 */
export function buildQuery(embeddings: Float32Array[]): Float32Array {
  if (embeddings.length === 0) {
    throw new Error('Cần ít nhất một vector để dựng truy vấn')
  }
  const dim = embeddings[0]!.length
  const acc = new Float32Array(dim)
  for (const e of embeddings) {
    for (let i = 0; i < dim; i++) acc[i]! += e[i]!
  }
  return l2normalize(acc)
}

/** Xếp hạng ảnh theo độ giống với truy vấn, lọc theo ngưỡng, sắp giảm dần. */
export function rank(
  query: Float32Array,
  records: PhotoRecord[],
  threshold: number,
): Match[] {
  const matches: Match[] = []

  for (const rec of records) {
    let best = -Infinity
    let bestBox: Match['box'] | null = null

    for (const f of rec.faces) {
      const s = cosine(query, f.embedding)
      if (s > best) {
        best = s
        bestBox = f.box
      }
    }

    if (bestBox !== null && best >= threshold) {
      matches.push({ fileId: rec.fileId, name: rec.name, score: best, box: bestBox })
    }
  }

  matches.sort((a, b) => b.score - a.score)
  return matches
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/matcher.test.ts`
Expected: PASS, 14 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/matcher.ts tests/matcher.test.ts
git commit -m "feat: so khớp khuôn mặt bằng cosine với gộp nhiều ảnh mẫu"
```

---

### Task 6: Cache IndexedDB

**Files:**
- Create: `src/core/cache.ts`
- Test: `tests/cache.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { openCache, type PhotoCache } from '../src/core/cache'
import type { PhotoRecord } from '../src/shared/types'

function rec(fileId: string, engineVersion = 'buffalo_s@1'): PhotoRecord {
  return {
    fileId,
    folderId: 'F1',
    name: `${fileId}.jpg`,
    modifiedTime: '2026-01-01T00:00:00Z',
    faces: [{ box: [0, 0, 5, 5], detScore: 0.9, embedding: new Float32Array([1, 0, 0]) }],
    engineVersion,
    scannedAt: 1,
  }
}

describe('PhotoCache', () => {
  let cache: PhotoCache

  beforeEach(async () => {
    indexedDB = new IDBFactory()
    cache = await openCache()
  })

  it('ghi rồi đọc lại được một record', async () => {
    await cache.put(rec('a'))
    const all = await cache.getByFolder('F1')
    expect(all).toHaveLength(1)
    expect(all[0]!.fileId).toBe('a')
  })

  it('giữ nguyên Float32Array sau khi đọc lại', async () => {
    await cache.put(rec('a'))
    const all = await cache.getByFolder('F1')
    expect(all[0]!.faces[0]!.embedding).toBeInstanceOf(Float32Array)
    expect(Array.from(all[0]!.faces[0]!.embedding)).toEqual([1, 0, 0])
  })

  it('chỉ trả về record của đúng folder được hỏi', async () => {
    await cache.put(rec('a'))
    await cache.put({ ...rec('b'), folderId: 'F2' })
    const all = await cache.getByFolder('F1')
    expect(all.map((r) => r.fileId)).toEqual(['a'])
  })

  it('bỏ qua record có engineVersion cũ', async () => {
    await cache.put(rec('cu', 'buffalo_s@0'))
    await cache.put(rec('moi'))
    const all = await cache.getByFolder('F1')
    expect(all.map((r) => r.fileId)).toEqual(['moi'])
  })

  it('scannedFileIds trả về đúng tập id đã quét của folder', async () => {
    await cache.put(rec('a'))
    await cache.put(rec('b'))
    const ids = await cache.scannedFileIds('F1')
    expect([...ids].sort()).toEqual(['a', 'b'])
  })

  it('scannedFileIds không tính record có engineVersion cũ', async () => {
    await cache.put(rec('cu', 'buffalo_s@0'))
    const ids = await cache.scannedFileIds('F1')
    expect(ids.size).toBe(0)
  })

  it('ghi đè record khi put lại cùng fileId', async () => {
    await cache.put(rec('a'))
    await cache.put({ ...rec('a'), name: 'ten-moi.jpg' })
    const all = await cache.getByFolder('F1')
    expect(all).toHaveLength(1)
    expect(all[0]!.name).toBe('ten-moi.jpg')
  })

  it('clearFolder xoá hết record của folder đó', async () => {
    await cache.put(rec('a'))
    await cache.clearFolder('F1')
    expect(await cache.getByFolder('F1')).toEqual([])
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/cache.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/core/cache.ts`**

```ts
import { ENGINE_VERSION, type PhotoRecord } from '../shared/types'

const DB_NAME = 'findfacedrive'
const DB_VERSION = 1
const STORE = 'photos'

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export interface PhotoCache {
  put(record: PhotoRecord): Promise<void>
  getByFolder(folderId: string): Promise<PhotoRecord[]>
  scannedFileIds(folderId: string): Promise<Set<string>>
  clearFolder(folderId: string): Promise<void>
}

export async function openCache(): Promise<PhotoCache> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'fileId' })
      store.createIndex('folderId', 'folderId', { unique: false })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

  async function readFolder(folderId: string): Promise<PhotoRecord[]> {
    const tx = db.transaction(STORE, 'readonly')
    const index = tx.objectStore(STORE).index('folderId')
    const all = await promisify(index.getAll(IDBKeyRange.only(folderId)))
    // Record sinh bởi model khác thuộc một không gian đặc trưng khác. Trộn vào
    // sẽ cho kết quả sai mà không hề báo lỗi, nên loại thẳng.
    return (all as PhotoRecord[]).filter((r) => r.engineVersion === ENGINE_VERSION)
  }

  return {
    async put(record) {
      const tx = db.transaction(STORE, 'readwrite')
      await promisify(tx.objectStore(STORE).put(record))
    },

    getByFolder: readFolder,

    async scannedFileIds(folderId) {
      const records = await readFolder(folderId)
      return new Set(records.map((r) => r.fileId))
    },

    async clearFolder(folderId) {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const keys = await promisify(
        store.index('folderId').getAllKeys(IDBKeyRange.only(folderId)),
      )
      for (const k of keys) await promisify(store.delete(k as IDBValidKey))
    },
  }
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/cache.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/cache.ts tests/cache.test.ts
git commit -m "feat: cache embedding trong IndexedDB, vô hiệu hoá theo engineVersion"
```

---

### Task 7: Căn chỉnh khuôn mặt (biến đổi Umeyama)

ArcFace chỉ cho kết quả đúng khi khuôn mặt đã được xoay/co giãn về đúng tư thế chuẩn 112×112. Bỏ qua bước này là độ chính xác sụp hoàn toàn. Toán thuần tuý nên test được chính xác.

**Files:**
- Create: `src/engine/align.ts`
- Test: `tests/align.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect } from 'vitest'
import { estimateSimilarity, ARCFACE_REFERENCE } from '../src/engine/align'

type Pt = [number, number]

describe('estimateSimilarity', () => {
  it('cho ra phép đồng nhất khi nguồn trùng đích', () => {
    const { a, b, tx, ty } = estimateSimilarity(ARCFACE_REFERENCE, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(1, 5)
    expect(b).toBeCloseTo(0, 5)
    expect(tx).toBeCloseTo(0, 4)
    expect(ty).toBeCloseTo(0, 4)
  })

  it('tìm đúng hệ số co khi nguồn bị phóng to gấp đôi', () => {
    const src = ARCFACE_REFERENCE.map(([x, y]) => [x * 2, y * 2] as Pt)
    const { a, b } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(0.5, 5)
    expect(b).toBeCloseTo(0, 5)
  })

  it('tìm đúng phép xoay 90 độ', () => {
    const cx = ARCFACE_REFERENCE.reduce((s, p) => s + p[0], 0) / 5
    const cy = ARCFACE_REFERENCE.reduce((s, p) => s + p[1], 0) / 5
    // Xoay điểm tham chiếu 90 độ quanh trọng tâm của chính nó.
    const src = ARCFACE_REFERENCE.map(([x, y]) => {
      const dx = x - cx
      const dy = y - cy
      return [cx - dy, cy + dx] as Pt
    })
    const { a, b } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(0, 4)
    expect(b).toBeCloseTo(-1, 4)
  })

  it('tìm đúng phép tịnh tiến thuần tuý', () => {
    const src = ARCFACE_REFERENCE.map(([x, y]) => [x + 10, y - 7] as Pt)
    const { a, b, tx, ty } = estimateSimilarity(src, ARCFACE_REFERENCE)
    expect(a).toBeCloseTo(1, 5)
    expect(b).toBeCloseTo(0, 5)
    expect(tx).toBeCloseTo(-10, 4)
    expect(ty).toBeCloseTo(7, 4)
  })

  it('phép biến đổi tìm được đưa nguồn về đúng đích', () => {
    const src: Pt[] = [[10, 20], [50, 22], [30, 40], [14, 60], [46, 61]]
    const { a, b, tx, ty } = estimateSimilarity(src, ARCFACE_REFERENCE)
    // Áp phép biến đổi lên từng điểm nguồn, so với đích.
    src.forEach(([x, y], i) => {
      const px = a * x - b * y + tx
      const py = b * x + a * y + ty
      expect(px).toBeCloseTo(ARCFACE_REFERENCE[i]![0], 0)
      expect(py).toBeCloseTo(ARCFACE_REFERENCE[i]![1], 0)
    })
  })
})

describe('ARCFACE_REFERENCE', () => {
  it('có đúng 5 điểm mốc nằm trong khung 112x112', () => {
    expect(ARCFACE_REFERENCE).toHaveLength(5)
    for (const [x, y] of ARCFACE_REFERENCE) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(112)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(112)
    }
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/align.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/engine/align.ts`**

```ts
export type Point = [number, number]

/**
 * Vị trí chuẩn của 5 điểm mốc trong ảnh 112x112 mà ArcFace được huấn luyện.
 * Thứ tự: mắt trái, mắt phải, mũi, khoé miệng trái, khoé miệng phải.
 * Đây là hằng số của mô hình, không được tự ý sửa.
 */
export const ARCFACE_REFERENCE: Point[] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
]

export interface SimilarityTransform {
  /** x' = a*x - b*y + tx ; y' = b*x + a*y + ty */
  a: number
  b: number
  tx: number
  ty: number
}

/**
 * Ước lượng phép biến đổi tương tự (xoay + co giãn đều + tịnh tiến) đưa `src`
 * về `dst` theo nghĩa bình phương tối thiểu. Đây là bài toán Procrustes 2D,
 * có lời giải đóng nên không cần lặp.
 */
export function estimateSimilarity(src: Point[], dst: Point[]): SimilarityTransform {
  const n = src.length
  if (n !== dst.length || n === 0) {
    throw new Error('src và dst phải cùng số điểm và khác rỗng')
  }

  let msx = 0, msy = 0, mdx = 0, mdy = 0
  for (let i = 0; i < n; i++) {
    msx += src[i]![0]; msy += src[i]![1]
    mdx += dst[i]![0]; mdy += dst[i]![1]
  }
  msx /= n; msy /= n; mdx /= n; mdy /= n

  let sxx = 0  // Σ (x·u + y·v) — thành phần cùng pha
  let sxy = 0  // Σ (x·v - y·u) — thành phần lệch pha 90 độ
  let norm = 0
  for (let i = 0; i < n; i++) {
    const x = src[i]![0] - msx
    const y = src[i]![1] - msy
    const u = dst[i]![0] - mdx
    const v = dst[i]![1] - mdy
    sxx += x * u + y * v
    sxy += x * v - y * u
    norm += x * x + y * y
  }

  if (norm === 0) throw new Error('Các điểm nguồn trùng nhau, không ước lượng được')

  const a = sxx / norm
  const b = sxy / norm
  const tx = mdx - (a * msx - b * msy)
  const ty = mdy - (b * msx + a * msy)

  return { a, b, tx, ty }
}

/**
 * Cắt và căn chỉnh một khuôn mặt về ảnh 112x112 chuẩn ArcFace.
 * Ma trận canvas setTransform(a, b, c, d, e, f) tính x' = a*x + c*y + e nên
 * tham số c chính là -b của ta.
 */
export function alignFace(
  source: ImageBitmap | OffscreenCanvas,
  landmarks: Point[],
): OffscreenCanvas {
  const { a, b, tx, ty } = estimateSimilarity(landmarks, ARCFACE_REFERENCE)
  const canvas = new OffscreenCanvas(112, 112)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(a, b, -b, a, tx, ty)
  ctx.drawImage(source, 0, 0)
  return canvas
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/align.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/engine/align.ts tests/align.test.ts
git commit -m "feat: căn chỉnh khuôn mặt về chuẩn ArcFace 112x112"
```

---

### Task 8: Giải mã đầu ra SCRFD và NMS

SCRFD không trả thẳng hộp bao mà trả khoảng cách từ tâm ô lưới ra bốn cạnh, nhân với stride. Giải mã sai là không phát hiện được mặt nào hoặc ra hộp bậy.

**Files:**
- Create: `src/engine/scrfd.ts`
- Test: `tests/scrfd.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect } from 'vitest'
import { anchorCenters, decodeStride, iou, nms } from '../src/engine/scrfd'

describe('anchorCenters', () => {
  it('sinh đúng số tâm cho lưới 2x2 với 2 anchor mỗi ô', () => {
    const centers = anchorCenters(2, 2, 8, 2)
    expect(centers).toHaveLength(8)
  })

  it('đặt tâm tại toạ độ ô nhân với stride, lặp lại theo số anchor', () => {
    const centers = anchorCenters(2, 2, 8, 2)
    expect(centers.slice(0, 4)).toEqual([[0, 0], [0, 0], [8, 0], [8, 0]])
    expect(centers.slice(4)).toEqual([[0, 8], [0, 8], [8, 8], [8, 8]])
  })
})

describe('decodeStride', () => {
  it('đổi khoảng cách bốn cạnh thành hộp bao quanh tâm', () => {
    // Lưới 1x1, 1 anchor, stride 8 -> tâm (0,0).
    const scores = new Float32Array([0.9])
    // Khoảng cách [trái, trên, phải, dưới] = [1, 2, 3, 4] ô -> nhân 8.
    const bboxes = new Float32Array([1, 2, 3, 4])
    const kps = new Float32Array([1, 1, 2, 2, 3, 3, 4, 4, 5, 5])

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 1)

    expect(out).toHaveLength(1)
    expect(out[0]!.box).toEqual([-8, -16, 24, 32])
  })

  it('đổi khoảng cách điểm mốc thành toạ độ tuyệt đối', () => {
    const scores = new Float32Array([0.9])
    const bboxes = new Float32Array([1, 1, 1, 1])
    const kps = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 1)

    expect(out[0]!.landmarks[0]).toEqual([8, 16])
    expect(out[0]!.landmarks[4]).toEqual([72, 80])
  })

  it('loại bỏ ứng viên dưới ngưỡng tin cậy', () => {
    const scores = new Float32Array([0.9, 0.2])
    const bboxes = new Float32Array([1, 1, 1, 1, 1, 1, 1, 1])
    const kps = new Float32Array(20).fill(1)

    const out = decodeStride(scores, bboxes, kps, 1, 2, 8, 1, 0.5, 1)

    expect(out).toHaveLength(1)
  })

  it('chia toạ độ cho hệ số co để trả về hệ toạ độ ảnh gốc', () => {
    const scores = new Float32Array([0.9])
    const bboxes = new Float32Array([1, 1, 1, 1])
    const kps = new Float32Array(10).fill(1)

    const out = decodeStride(scores, bboxes, kps, 1, 1, 8, 1, 0.5, 0.5)

    // Tâm (0,0), khoảng cách 8 mỗi phía, chia hệ số co 0.5 -> nhân đôi.
    expect(out[0]!.box).toEqual([-16, -16, 16, 16])
  })
})

describe('iou', () => {
  it('bằng 1 với hai hộp trùng khít', () => {
    expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBeCloseTo(1, 6)
  })

  it('bằng 0 với hai hộp rời nhau', () => {
    expect(iou([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0)
  })

  it('tính đúng phần chồng lấn một phần', () => {
    // Giao 5x10=50, hợp 100+100-50=150.
    expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(50 / 150, 6)
  })
})

describe('nms', () => {
  const face = (box: [number, number, number, number], detScore: number) => ({
    box,
    landmarks: [] as [number, number][],
    detScore,
  })

  it('giữ hộp điểm cao và bỏ hộp chồng lấn điểm thấp', () => {
    const out = nms([face([0, 0, 10, 10], 0.9), face([1, 1, 11, 11], 0.5)], 0.4)
    expect(out).toHaveLength(1)
    expect(out[0]!.detScore).toBe(0.9)
  })

  it('giữ cả hai khi chúng không chồng lấn', () => {
    const out = nms([face([0, 0, 10, 10], 0.9), face([50, 50, 60, 60], 0.5)], 0.4)
    expect(out).toHaveLength(2)
  })

  it('trả về danh sách sắp giảm dần theo điểm', () => {
    const out = nms(
      [face([0, 0, 10, 10], 0.5), face([50, 50, 60, 60], 0.9)],
      0.4,
    )
    expect(out.map((f) => f.detScore)).toEqual([0.9, 0.5])
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/scrfd.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/engine/scrfd.ts`**

```ts
import type { Point } from './align'

export type Box = [number, number, number, number]

export interface Candidate {
  box: Box
  landmarks: Point[]
  detScore: number
}

export const DET_THRESHOLD = 0.5
export const NMS_IOU = 0.4
export const DET_SIZE = 640
/** SCRFD-500M dùng 2 anchor cho mỗi ô lưới, ở cả ba mức stride. */
export const NUM_ANCHORS = 2
export const STRIDES = [8, 16, 32] as const

/**
 * Tâm của từng anchor, duyệt theo thứ tự hàng trước cột sau, mỗi ô lặp lại
 * `numAnchors` lần — khớp với cách SCRFD sắp xếp đầu ra.
 */
export function anchorCenters(
  height: number,
  width: number,
  stride: number,
  numAnchors: number,
): Point[] {
  const centers: Point[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let a = 0; a < numAnchors; a++) {
        centers.push([x * stride, y * stride])
      }
    }
  }
  return centers
}

/**
 * Giải mã đầu ra của một mức stride.
 * SCRFD dự đoán khoảng cách (tính theo số ô) từ tâm anchor tới bốn cạnh của
 * hộp, và tới từng điểm mốc. Nhân stride để về pixel, chia `scale` để về hệ
 * toạ độ của ảnh gốc trước khi bị co cho vừa khung 640x640.
 */
export function decodeStride(
  scores: Float32Array,
  bboxes: Float32Array,
  kps: Float32Array,
  gridHeight: number,
  gridWidth: number,
  stride: number,
  numAnchors: number,
  threshold: number,
  scale: number,
): Candidate[] {
  const centers = anchorCenters(gridHeight, gridWidth, stride, numAnchors)
  const out: Candidate[] = []

  for (let i = 0; i < scores.length; i++) {
    const score = scores[i]!
    if (score < threshold) continue

    const [cx, cy] = centers[i]!
    const b = i * 4
    const box: Box = [
      (cx - bboxes[b]! * stride) / scale,
      (cy - bboxes[b + 1]! * stride) / scale,
      (cx + bboxes[b + 2]! * stride) / scale,
      (cy + bboxes[b + 3]! * stride) / scale,
    ]

    const k = i * 10
    const landmarks: Point[] = []
    for (let j = 0; j < 5; j++) {
      landmarks.push([
        (cx + kps[k + j * 2]! * stride) / scale,
        (cy + kps[k + j * 2 + 1]! * stride) / scale,
      ])
    }

    out.push({ box, landmarks, detScore: score })
  }

  return out
}

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a[0], b[0])
  const y1 = Math.max(a[1], b[1])
  const x2 = Math.min(a[2], b[2])
  const y2 = Math.min(a[3], b[3])

  const w = Math.max(0, x2 - x1)
  const h = Math.max(0, y2 - y1)
  const inter = w * h
  if (inter === 0) return 0

  const areaA = (a[2] - a[0]) * (a[3] - a[1])
  const areaB = (b[2] - b[0]) * (b[3] - b[1])
  return inter / (areaA + areaB - inter)
}

/** Ba mức stride thường cùng bắt một khuôn mặt; NMS gộp chúng lại làm một. */
export function nms(candidates: Candidate[], iouThreshold: number): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.detScore - a.detScore)
  const kept: Candidate[] = []

  for (const c of sorted) {
    if (kept.every((k) => iou(k.box, c.box) <= iouThreshold)) {
      kept.push(c)
    }
  }
  return kept
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/scrfd.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 5: Commit**

```bash
git add src/engine/scrfd.ts tests/scrfd.test.ts
git commit -m "feat: giải mã đầu ra SCRFD và khử trùng lặp bằng NMS"
```

---

### Task 9: Tải model và nối engine ONNX

**Files:**
- Create: `scripts/fetch-models.mjs`
- Create: `src/engine/engine.ts`
- Create: `src/engine/face-worker.ts`

- [ ] **Step 1: Viết `scripts/fetch-models.mjs`**

Model không commit vào git (đã có trong `.gitignore`), tải bằng script để mọi máy đều dựng lại được.

```js
import { createWriteStream } from 'node:fs'
import { mkdir, rm, readdir, rename, access } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const URL_ZIP = 'https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_s.zip'
const OUT_DIR = 'public/models'
const NEEDED = ['det_500m.onnx', 'w600k_mbf.onnx']

async function exists(p) {
  try { await access(p); return true } catch { return false }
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
console.log(`Đang tải buffalo_s (~16MB) từ ${URL_ZIP} ...`)

const res = await fetch(URL_ZIP)
if (!res.ok) throw new Error(`Tải thất bại: HTTP ${res.status}`)
await pipeline(res.body, createWriteStream(`${OUT_DIR}/buffalo_s.zip`))

// tar có sẵn trên Windows 10+, macOS và hầu hết bản Linux hiện đại.
await execFileAsync('tar', ['-xf', 'buffalo_s.zip'], { cwd: OUT_DIR })

// Zip giải nén ra thư mục con buffalo_s/; kéo hai file cần dùng lên trên.
for (const entry of await readdir(`${OUT_DIR}/buffalo_s`)) {
  if (NEEDED.includes(entry)) {
    await rename(`${OUT_DIR}/buffalo_s/${entry}`, `${OUT_DIR}/${entry}`)
  }
}
await rm(`${OUT_DIR}/buffalo_s`, { recursive: true, force: true })
await rm(`${OUT_DIR}/buffalo_s.zip`, { force: true })

console.log('Xong:', NEEDED.map((f) => `${OUT_DIR}/${f}`).join(', '))
```

- [ ] **Step 2: Chạy script và kiểm tra file**

Run: `npm run models`
Expected: in ra `Xong: public/models/det_500m.onnx, public/models/w600k_mbf.onnx`

Run: `ls -la public/models`
Expected: `det_500m.onnx` khoảng 2–3MB, `w600k_mbf.onnx` khoảng 13MB.

- [ ] **Step 3: Viết `src/engine/engine.ts`**

```ts
import * as ort from 'onnxruntime-web'
import { alignFace, type Point } from './align'
import {
  decodeStride,
  nms,
  DET_SIZE,
  DET_THRESHOLD,
  NMS_IOU,
  NUM_ANCHORS,
  STRIDES,
  type Candidate,
} from './scrfd'
import { l2normalize } from '../core/matcher'
import type { DetectedFace } from '../shared/types'

let detSession: ort.InferenceSession | null = null
let recSession: ort.InferenceSession | null = null

/**
 * Vì sao không bật WASM đa luồng: đa luồng cần SharedArrayBuffer, cái đó cần
 * cross-origin isolation (COEP require-corp), mà bật COEP lại chặn luôn việc
 * tải ảnh thumbnail từ lh3.googleusercontent.com — đúng thứ ta cần. Hai yêu
 * cầu xung đột trực tiếp, nên chọn: giữ ảnh tải được, chấp nhận một luồng.
 * WebGPU không dính ràng buộc này nên được ưu tiên khi máy hỗ trợ.
 */
export async function initEngine(baseUrl: string): Promise<void> {
  if (detSession && recSession) return

  ort.env.wasm.wasmPaths = `${baseUrl}ort/`
  ort.env.wasm.numThreads = 1
  ort.env.wasm.simd = true

  const providers: string[] = []
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) providers.push('webgpu')
  providers.push('wasm')

  const opts: ort.InferenceSession.SessionOptions = {
    executionProviders: providers,
    graphOptimizationLevel: 'all',
  }

  detSession = await ort.InferenceSession.create(`${baseUrl}models/det_500m.onnx`, opts)
  recSession = await ort.InferenceSession.create(`${baseUrl}models/w600k_mbf.onnx`, opts)
}

/** Co ảnh cho vừa khung vuông, dán vào góc trên trái, phần thừa để đen. */
function letterbox(bitmap: ImageBitmap, size: number): { canvas: OffscreenCanvas; scale: number } {
  const scale = Math.min(size / bitmap.width, size / bitmap.height)
  const canvas = new OffscreenCanvas(size, size)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(bitmap, 0, 0, bitmap.width * scale, bitmap.height * scale)
  return { canvas, scale }
}

/** RGBA của canvas -> tensor NCHW RGB đã chuẩn hoá. */
function toTensor(canvas: OffscreenCanvas, mean: number, std: number): ort.Tensor {
  const { width: w, height: h } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
  const out = new Float32Array(3 * w * h)
  const plane = w * h

  for (let i = 0; i < plane; i++) {
    out[i] = (data[i * 4]! - mean) / std
    out[plane + i] = (data[i * 4 + 1]! - mean) / std
    out[plane * 2 + i] = (data[i * 4 + 2]! - mean) / std
  }
  return new ort.Tensor('float32', out, [1, 3, h, w])
}

async function detect(bitmap: ImageBitmap): Promise<Candidate[]> {
  const { canvas, scale } = letterbox(bitmap, DET_SIZE)
  const input = toTensor(canvas, 127.5, 128.0)

  const result = await detSession!.run({ [detSession!.inputNames[0]!]: input })
  const names = detSession!.outputNames

  const candidates: Candidate[] = []
  STRIDES.forEach((stride, i) => {
    const grid = DET_SIZE / stride
    candidates.push(
      ...decodeStride(
        result[names[i]!]!.data as Float32Array,
        result[names[i + 3]!]!.data as Float32Array,
        result[names[i + 6]!]!.data as Float32Array,
        grid,
        grid,
        stride,
        NUM_ANCHORS,
        DET_THRESHOLD,
        scale,
      ),
    )
  })

  return nms(candidates, NMS_IOU)
}

async function embed(bitmap: ImageBitmap, landmarks: Point[]): Promise<Float32Array> {
  const aligned = alignFace(bitmap, landmarks)
  const input = toTensor(aligned, 127.5, 127.5)
  const result = await recSession!.run({ [recSession!.inputNames[0]!]: input })
  const raw = result[recSession!.outputNames[0]!]!.data as Float32Array
  return l2normalize(raw)
}

export async function detectAndEmbed(bitmap: ImageBitmap): Promise<DetectedFace[]> {
  const candidates = await detect(bitmap)
  const faces: DetectedFace[] = []

  for (const c of candidates) {
    faces.push({
      box: c.box,
      landmarks: c.landmarks,
      detScore: c.detScore,
      embedding: await embed(bitmap, c.landmarks),
    })
  }
  return faces
}
```

- [ ] **Step 4: Viết `src/engine/face-worker.ts`**

Engine chạy trong Web Worker để vòng lặp suy luận không làm đơ giao diện.

```ts
import { initEngine, detectAndEmbed } from './engine'
import type { DetectedFace } from '../shared/types'

export type WorkerRequest =
  | { type: 'init'; baseUrl: string }
  | { type: 'detect'; id: number; bitmap: ImageBitmap }

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'result'; id: number; faces: DetectedFace[] }
  | { type: 'error'; id: number; message: string }

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data

  if (msg.type === 'init') {
    await initEngine(msg.baseUrl)
    ;(self as unknown as Worker).postMessage({ type: 'ready' } satisfies WorkerResponse)
    return
  }

  try {
    const faces = await detectAndEmbed(msg.bitmap)
    msg.bitmap.close()
    ;(self as unknown as Worker).postMessage({
      type: 'result', id: msg.id, faces,
    } satisfies WorkerResponse)
  } catch (err) {
    msg.bitmap.close()
    ;(self as unknown as Worker).postMessage({
      type: 'error', id: msg.id, message: String(err),
    } satisfies WorkerResponse)
  }
}
```

- [ ] **Step 5: Kiểm tra kiểu**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 6: Commit**

```bash
git add scripts/fetch-models.mjs src/engine/engine.ts src/engine/face-worker.ts
git commit -m "feat: engine ONNX phát hiện và trích đặc trưng khuôn mặt trong Web Worker"
```

---

### Task 10: Điều phối quét có khả năng chạy tiếp

**Files:**
- Create: `src/core/scanner.ts`
- Test: `tests/scanner.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect, vi } from 'vitest'
import { scanFolder, type ScanDeps, type ScanProgress } from '../src/core/scanner'
import { ENGINE_VERSION, type DriveFile, type PhotoRecord } from '../src/shared/types'

function file(id: string): DriveFile {
  return { id, name: `${id}.jpg`, mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z' }
}

function deps(over: Partial<ScanDeps> = {}): ScanDeps {
  const stored: PhotoRecord[] = []
  return {
    listImages: async function* () { yield file('a'); yield file('b') },
    fetchBitmap: vi.fn().mockResolvedValue({} as ImageBitmap),
    detectFaces: vi.fn().mockResolvedValue([
      { box: [0, 0, 1, 1], landmarks: [], detScore: 0.9, embedding: new Float32Array([1, 0]) },
    ]),
    alreadyScanned: async () => new Set<string>(),
    save: vi.fn(async (r: PhotoRecord) => { stored.push(r) }),
    ...over,
  }
}

describe('scanFolder', () => {
  it('lưu một record cho mỗi ảnh chưa quét', async () => {
    const d = deps()
    await scanFolder('F1', d, () => {})
    expect(d.save).toHaveBeenCalledTimes(2)
  })

  it('gắn folderId và engineVersion vào record đã lưu', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({ save: async (r) => { saved.push(r) } })
    await scanFolder('F1', d, () => {})
    expect(saved[0]!.folderId).toBe('F1')
    expect(saved[0]!.engineVersion).toBe(ENGINE_VERSION)
  })

  it('bỏ qua ảnh đã có trong cache', async () => {
    const d = deps({ alreadyScanned: async () => new Set(['a']) })
    await scanFolder('F1', d, () => {})
    expect(d.fetchBitmap).toHaveBeenCalledTimes(1)
    expect(d.save).toHaveBeenCalledTimes(1)
  })

  it('lưu record với mảng faces rỗng khi ảnh không có mặt nào', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({
      detectFaces: async () => [],
      save: async (r) => { saved.push(r) },
    })
    await scanFolder('F1', d, () => {})
    expect(saved).toHaveLength(2)
    expect(saved[0]!.faces).toEqual([])
  })

  it('một ảnh lỗi không làm dừng các ảnh còn lại', async () => {
    const d = deps({
      fetchBitmap: vi.fn(async (f: DriveFile) => {
        if (f.id === 'a') throw new Error('tải hỏng')
        return {} as ImageBitmap
      }),
    })
    const progress: ScanProgress[] = []
    await scanFolder('F1', d, (p) => progress.push(p))
    expect(d.save).toHaveBeenCalledTimes(1)
    expect(progress.at(-1)!.failed).toBe(1)
  })

  it('báo tiến độ tăng dần và có tổng số', async () => {
    const progress: ScanProgress[] = []
    await scanFolder('F1', deps(), (p) => progress.push(p))
    const last = progress.at(-1)!
    expect(last.total).toBe(2)
    expect(last.done).toBe(2)
  })

  it('không lưu landmarks vào record (chỉ cần lúc căn chỉnh)', async () => {
    const saved: PhotoRecord[] = []
    const d = deps({ save: async (r) => { saved.push(r) } })
    await scanFolder('F1', d, () => {})
    expect(saved[0]!.faces[0]).not.toHaveProperty('landmarks')
  })

  it('dừng khi signal bị abort', async () => {
    const ac = new AbortController()
    const d = deps({
      listImages: async function* () {
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) yield file(id)
      },
      fetchBitmap: vi.fn(async () => { ac.abort(); return {} as ImageBitmap }),
    })
    await scanFolder('F1', d, () => {}, ac.signal)
    expect((d.save as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThan(6)
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/scanner.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/core/scanner.ts`**

Scanner nhận mọi phụ thuộc qua tham số. Nhờ vậy nó test được hoàn toàn bằng Node mà không cần Chrome, IndexedDB hay ONNX.

```ts
import { mapWithLimit } from '../shared/concurrency'
import {
  ENGINE_VERSION,
  type DetectedFace,
  type DriveFile,
  type PhotoRecord,
} from '../shared/types'

/** Drive chặn nếu bắn quá nhiều request cùng lúc; 6 là mức an toàn. */
const CONCURRENCY = 6

export interface ScanDeps {
  listImages: (folderId: string) => AsyncIterable<DriveFile>
  fetchBitmap: (file: DriveFile) => Promise<ImageBitmap>
  detectFaces: (bitmap: ImageBitmap) => Promise<DetectedFace[]>
  alreadyScanned: (folderId: string) => Promise<Set<string>>
  save: (record: PhotoRecord) => Promise<void>
}

export interface ScanProgress {
  total: number
  done: number
  failed: number
  skipped: number
}

/**
 * Quét toàn bộ ảnh chưa có trong cache của một folder.
 * Ghi cache ngay sau từng ảnh, nên đóng panel giữa chừng thì lần sau chỉ quét
 * phần còn thiếu chứ không làm lại từ đầu.
 */
export async function scanFolder(
  folderId: string,
  deps: ScanDeps,
  onProgress: (p: ScanProgress) => void,
  signal?: AbortSignal,
): Promise<ScanProgress> {
  const scanned = await deps.alreadyScanned(folderId)

  const pending: DriveFile[] = []
  let skipped = 0
  for await (const f of deps.listImages(folderId)) {
    if (scanned.has(f.id)) skipped++
    else pending.push(f)
    if (signal?.aborted) break
  }

  const progress: ScanProgress = { total: pending.length, done: 0, failed: 0, skipped }
  onProgress({ ...progress })

  await mapWithLimit(
    pending,
    CONCURRENCY,
    async (file) => {
      try {
        const bitmap = await deps.fetchBitmap(file)
        const faces = await deps.detectFaces(bitmap)

        await deps.save({
          fileId: file.id,
          folderId,
          name: file.name,
          modifiedTime: file.modifiedTime,
          // Bỏ landmarks: chỉ cần lúc căn chỉnh, giữ lại chỉ tốn chỗ.
          faces: faces.map((f) => ({
            box: f.box,
            detScore: f.detScore,
            embedding: f.embedding,
          })),
          engineVersion: ENGINE_VERSION,
          scannedAt: Date.now(),
        })

        progress.done++
      } catch (err) {
        progress.failed++
        throw err
      } finally {
        onProgress({ ...progress })
      }
    },
    signal,
  )

  return { ...progress }
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/scanner.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/scanner.ts tests/scanner.test.ts
git commit -m "feat: điều phối quét folder, ghi cache từng ảnh để chạy tiếp được"
```

---

### Task 11: Trích folderId từ URL của Drive

**Files:**
- Create: `src/content/folder-id.ts`
- Test: `tests/folder-id.test.ts`

- [ ] **Step 1: Viết test thất bại**

```ts
import { describe, it, expect } from 'vitest'
import { parseFolderId } from '../src/content/folder-id'

describe('parseFolderId', () => {
  it('lấy được id từ URL folder thường', () => {
    expect(parseFolderId('https://drive.google.com/drive/folders/1AwJSCdMiVknLClph5RRrJ4XGd6kgHsw9'))
      .toBe('1AwJSCdMiVknLClph5RRrJ4XGd6kgHsw9')
  })

  it('lấy được id khi URL có tham số truy vấn', () => {
    expect(parseFolderId('https://drive.google.com/drive/folders/ABC123?usp=sharing'))
      .toBe('ABC123')
  })

  it('lấy được id từ URL dạng u/0', () => {
    expect(parseFolderId('https://drive.google.com/drive/u/0/folders/ABC123')).toBe('ABC123')
  })

  it('trả về null cho trang My Drive gốc', () => {
    expect(parseFolderId('https://drive.google.com/drive/my-drive')).toBeNull()
  })

  it('trả về null cho trang Shared with me', () => {
    expect(parseFolderId('https://drive.google.com/drive/shared-with-me')).toBeNull()
  })

  it('trả về null cho URL không phải Drive', () => {
    expect(parseFolderId('https://example.com/drive/folders/ABC')).toBeNull()
  })
})
```

- [ ] **Step 2: Chạy test để xác nhận nó thất bại**

Run: `npx vitest run tests/folder-id.test.ts`
Expected: FAIL — module chưa tồn tại.

- [ ] **Step 3: Viết `src/content/folder-id.ts`**

```ts
/**
 * Trích folderId từ URL Drive. Trả về null nếu người dùng không đang ở trong
 * một folder cụ thể (My Drive gốc, Shared with me, Recent, ...).
 */
export function parseFolderId(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.hostname !== 'drive.google.com') return null

  const m = parsed.pathname.match(/\/folders\/([A-Za-z0-9_-]+)/)
  return m ? m[1]! : null
}
```

- [ ] **Step 4: Chạy test để xác nhận nó đạt**

Run: `npx vitest run tests/folder-id.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/content/folder-id.ts tests/folder-id.test.ts
git commit -m "feat: trích folderId từ URL của Drive"
```

---

### Task 12: Manifest, service worker OAuth, và build script

**Files:**
- Create: `src/manifest.json`, `src/background/service-worker.ts`, `src/core/auth.ts`
- Create: `scripts/build.mjs`

- [ ] **Step 1: Viết `src/manifest.json`**

`__CLIENT_ID__` được build script thay bằng giá trị trong `.env.local`.

```json
{
  "manifest_version": 3,
  "name": "FindFaceDrive",
  "version": "0.1.0",
  "description": "Tìm ảnh của một người trong folder Google Drive bằng khuôn mặt.",
  "minimum_chrome_version": "116",
  "permissions": ["identity", "storage", "sidePanel", "downloads"],
  "host_permissions": [
    "https://www.googleapis.com/*",
    "https://drive.google.com/*",
    "https://lh3.googleusercontent.com/*"
  ],
  "oauth2": {
    "client_id": "__CLIENT_ID__",
    "scopes": ["https://www.googleapis.com/auth/drive.readonly"]
  },
  "background": { "service_worker": "background/service-worker.js", "type": "module" },
  "side_panel": { "default_path": "sidepanel/index.html" },
  "action": { "default_title": "FindFaceDrive" },
  "content_scripts": [
    {
      "matches": ["https://drive.google.com/*"],
      "js": ["content/drive-inject.js"],
      "run_at": "document_idle"
    }
  ],
  "content_security_policy": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
  },
  "web_accessible_resources": [
    { "resources": ["models/*", "ort/*"], "matches": ["https://drive.google.com/*"] }
  ]
}
```

`wasm-unsafe-eval` là bắt buộc — không có nó onnxruntime-web không khởi tạo được WASM và engine sẽ chết ngay khi nạp.

- [ ] **Step 2: Viết `src/background/service-worker.ts`**

Service worker MV3 bị Chrome kill sau khoảng 30 giây rảnh, nên nó chỉ giữ đúng một việc là môi giới token, không ôm vòng lặp quét.

```ts
type Message =
  | { type: 'getToken'; interactive: boolean }
  | { type: 'invalidateToken'; token: string }

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  if (msg.type === 'getToken') {
    chrome.identity.getAuthToken({ interactive: msg.interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        sendResponse({ error: chrome.runtime.lastError?.message ?? 'Không lấy được token' })
      } else {
        sendResponse({ token })
      }
    })
    return true // giữ kênh mở cho phản hồi bất đồng bộ
  }

  if (msg.type === 'invalidateToken') {
    chrome.identity.removeCachedAuthToken({ token: msg.token }, () => sendResponse({ ok: true }))
    return true
  }

  return false
})

chrome.action.onClicked.addListener((tab) => {
  if (tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId })
})
```

- [ ] **Step 3: Viết `src/core/auth.ts`**

```ts
let cached: string | null = null

function ask<T>(msg: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (res?.error) reject(new Error(res.error))
      else resolve(res as T)
    })
  })
}

export async function getToken(interactive = true): Promise<string> {
  if (cached) return cached
  const { token } = await ask<{ token: string }>({ type: 'getToken', interactive })
  cached = token
  return token
}

/** Gọi khi Drive trả 401: bỏ token hỏng rồi xin cái mới. */
export async function refreshToken(): Promise<string> {
  if (cached) {
    await ask({ type: 'invalidateToken', token: cached })
    cached = null
  }
  return getToken(true)
}

/** Bọc một lời gọi Drive: gặp 401 thì làm mới token và thử lại đúng một lần. */
export async function withToken<T>(fn: (token: string) => Promise<T>): Promise<T> {
  const token = await getToken()
  try {
    return await fn(token)
  } catch (err) {
    if (err instanceof Error && err.message.includes('401')) {
      return fn(await refreshToken())
    }
    throw err
  }
}
```

- [ ] **Step 4: Viết `scripts/build.mjs`**

```js
import * as esbuild from 'esbuild'
import { cp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'

const DIST = 'dist'
const watch = process.argv.includes('--watch')

await rm(DIST, { recursive: true, force: true })
await mkdir(DIST, { recursive: true })

// Client ID là bí mật của từng người dùng, đọc từ .env.local (đã gitignore).
let clientId = 'CHUA_CAU_HINH'
if (existsSync('.env.local')) {
  const env = await readFile('.env.local', 'utf8')
  clientId = env.match(/^OAUTH_CLIENT_ID=(.+)$/m)?.[1]?.trim() ?? clientId
}
if (clientId === 'CHUA_CAU_HINH') {
  console.warn('CẢNH BÁO: chưa có OAUTH_CLIENT_ID trong .env.local — xem docs/setup-oauth.md')
}

const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'))
manifest.oauth2.client_id = clientId
await writeFile(`${DIST}/manifest.json`, JSON.stringify(manifest, null, 2))

const common = {
  bundle: true,
  target: 'chrome116',
  sourcemap: true,
  logLevel: 'info',
}

// Content script phải là một file duy nhất, không phải ES module — Chrome nạp
// nó vào trang chủ nhà nên không có cơ chế import.
const builds = [
  { entryPoints: ['src/background/service-worker.ts'], outfile: `${DIST}/background/service-worker.js`, format: 'esm' },
  { entryPoints: ['src/content/drive-inject.ts'], outfile: `${DIST}/content/drive-inject.js`, format: 'iife' },
  { entryPoints: ['src/sidepanel/main.ts'], outfile: `${DIST}/sidepanel/main.js`, format: 'esm' },
  { entryPoints: ['src/engine/face-worker.ts'], outfile: `${DIST}/sidepanel/face-worker.js`, format: 'esm' },
]

for (const b of builds) {
  const ctx = await esbuild.context({ ...common, ...b })
  if (watch) await ctx.watch()
  else { await ctx.rebuild(); await ctx.dispose() }
}

await cp('src/sidepanel/index.html', `${DIST}/sidepanel/index.html`)
await cp('src/sidepanel/styles.css', `${DIST}/sidepanel/styles.css`)
await cp('public/models', `${DIST}/models`, { recursive: true })

// onnxruntime-web nạp file .wasm lúc chạy; CSP của extension chặn CDN nên
// phải kèm sẵn trong gói.
await mkdir(`${DIST}/ort`, { recursive: true })
const ortDist = 'node_modules/onnxruntime-web/dist'
for (const f of await readdir(ortDist)) {
  if (f.endsWith('.wasm') || f.endsWith('.mjs')) {
    await cp(`${ortDist}/${f}`, `${DIST}/ort/${f}`)
  }
}

console.log(watch ? 'Đang theo dõi thay đổi...' : 'Build xong -> dist/')
```

- [ ] **Step 5: Thêm script watch vào `package.json`**

Thêm dòng này vào mục `scripts`:

```json
"dev": "node scripts/build.mjs --watch"
```

- [ ] **Step 6: Kiểm tra kiểu**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 7: Commit**

```bash
git add src/manifest.json src/background/service-worker.ts src/core/auth.ts scripts/build.mjs package.json
git commit -m "feat: manifest MV3, môi giới token OAuth, build script esbuild"
```

---

### Task 13: Content script chèn nút vào Drive

**Files:**
- Create: `src/content/drive-inject.ts`

- [ ] **Step 1: Viết `src/content/drive-inject.ts`**

Drive là ứng dụng một trang: điều hướng sang folder khác không nạp lại trang, nên phải theo dõi URL thay vì chỉ đọc một lần lúc khởi động.

```ts
import { parseFolderId } from './folder-id'

const BUTTON_ID = 'ffd-open-panel'

function ensureButton(folderId: string): void {
  let btn = document.getElementById(BUTTON_ID) as HTMLButtonElement | null

  if (!btn) {
    btn = document.createElement('button')
    btn.id = BUTTON_ID
    btn.textContent = '🔍 Tìm ảnh khách'
    btn.style.cssText = [
      'position:fixed', 'right:20px', 'bottom:20px', 'z-index:9999',
      'padding:12px 18px', 'border:none', 'border-radius:24px',
      'background:#1a73e8', 'color:#fff', 'font-size:14px', 'font-weight:500',
      'cursor:pointer', 'box-shadow:0 2px 8px rgba(0,0,0,.3)',
    ].join(';')
    document.body.appendChild(btn)
  }

  btn.onclick = () => {
    chrome.runtime.sendMessage({ type: 'openPanel', folderId })
  }
}

function removeButton(): void {
  document.getElementById(BUTTON_ID)?.remove()
}

function sync(): void {
  const folderId = parseFolderId(location.href)
  if (folderId) ensureButton(folderId)
  else removeButton()
}

// Drive điều hướng bằng History API, không phát sự kiện nào tiện dùng, nên
// so URL định kỳ là cách đơn giản và bền nhất trước các thay đổi giao diện.
let lastUrl = ''
setInterval(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href
    sync()
  }
}, 500)

sync()
```

- [ ] **Step 2: Thêm xử lý `openPanel` vào service worker**

Trong `src/background/service-worker.ts`, thêm nhánh này vào trong `chrome.runtime.onMessage.addListener`, ngay trước dòng `return false`:

```ts
  if ((msg as { type: string }).type === 'openPanel') {
    const { folderId } = msg as unknown as { folderId: string }
    void chrome.storage.session.set({ activeFolderId: folderId })
    if (_sender.tab?.windowId !== undefined) {
      void chrome.sidePanel.open({ windowId: _sender.tab.windowId })
    }
    sendResponse({ ok: true })
    return true
  }
```

Đồng thời mở rộng kiểu `Message` ở đầu file:

```ts
type Message =
  | { type: 'getToken'; interactive: boolean }
  | { type: 'invalidateToken'; token: string }
  | { type: 'openPanel'; folderId: string }
```

- [ ] **Step 3: Kiểm tra kiểu**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 4: Commit**

```bash
git add src/content/drive-inject.ts src/background/service-worker.ts
git commit -m "feat: chèn nút mở panel vào giao diện Drive"
```

---

### Task 14: Khung side panel và giao diện quét

**Files:**
- Create: `src/sidepanel/index.html`, `src/sidepanel/styles.css`, `src/sidepanel/ui/scan-panel.ts`

- [ ] **Step 1: Viết `src/sidepanel/index.html`**

```html
<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <title>FindFaceDrive</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header>
      <h1>FindFaceDrive</h1>
      <p id="folder-label" class="muted">Chưa chọn folder</p>
    </header>

    <section id="scan-section">
      <button id="scan-btn" class="primary">Quét folder</button>
      <button id="stop-btn" class="secondary" hidden>Dừng</button>
      <div id="scan-progress" hidden>
        <div class="bar"><div id="scan-bar-fill"></div></div>
        <p id="scan-status" class="muted"></p>
      </div>
    </section>

    <section id="sample-section" hidden>
      <h2>Ảnh mẫu của khách</h2>
      <div id="drop-zone">Kéo thả 1–2 ảnh vào đây, hoặc bấm để chọn</div>
      <input id="file-input" type="file" accept="image/*" multiple hidden />
      <div id="face-choices" hidden>
        <p class="muted">Ảnh mẫu có nhiều người. Bấm chọn đúng khách:</p>
        <div id="face-choice-list"></div>
      </div>
    </section>

    <section id="results-section" hidden>
      <div class="row">
        <label for="threshold">Độ chặt: <span id="threshold-value"></span></label>
        <input id="threshold" type="range" min="0.15" max="0.75" step="0.01" />
      </div>
      <div class="row">
        <span id="result-count" class="muted"></span>
        <button id="select-all" class="link">Chọn tất cả</button>
        <button id="select-none" class="link">Bỏ chọn</button>
      </div>
      <div id="results-grid"></div>
      <button id="download-btn" class="primary">Tải ZIP các ảnh đã chọn</button>
    </section>

    <p id="error" class="error" hidden></p>

    <script type="module" src="main.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Viết `src/sidepanel/styles.css`**

```css
* { box-sizing: border-box; }

body {
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  margin: 0;
  padding: 16px;
  color: #202124;
  background: #fff;
}

h1 { font-size: 16px; margin: 0 0 4px; }
h2 { font-size: 14px; margin: 16px 0 8px; }
.muted { color: #5f6368; font-size: 12px; margin: 4px 0; }
.error { color: #d93025; font-size: 13px; }
.row { display: flex; align-items: center; gap: 8px; margin: 8px 0; }

button { font: inherit; cursor: pointer; border-radius: 4px; }
.primary { background: #1a73e8; color: #fff; border: none; padding: 10px 16px; width: 100%; }
.primary:disabled { background: #dadce0; cursor: not-allowed; }
.secondary { background: #fff; color: #1a73e8; border: 1px solid #dadce0; padding: 8px 14px; }
.link { background: none; border: none; color: #1a73e8; padding: 0; font-size: 12px; }

.bar { height: 6px; background: #e8eaed; border-radius: 3px; overflow: hidden; margin: 8px 0; }
#scan-bar-fill { height: 100%; width: 0; background: #1a73e8; transition: width .2s; }

#drop-zone {
  border: 2px dashed #dadce0;
  border-radius: 8px;
  padding: 24px 12px;
  text-align: center;
  color: #5f6368;
  cursor: pointer;
}
#drop-zone.over { border-color: #1a73e8; background: #e8f0fe; }

#face-choice-list { display: flex; gap: 8px; flex-wrap: wrap; }
#face-choice-list img {
  width: 64px; height: 64px; object-fit: cover;
  border: 3px solid transparent; border-radius: 6px; cursor: pointer;
}
#face-choice-list img.selected { border-color: #1a73e8; }

#results-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 8px;
  margin: 8px 0;
}
.result-tile { position: relative; cursor: pointer; }
.result-tile img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 4px; display: block; }
.result-tile.unselected img { opacity: .35; }
.result-tile .score {
  position: absolute; bottom: 2px; right: 2px;
  background: rgba(0,0,0,.7); color: #fff;
  font-size: 10px; padding: 1px 4px; border-radius: 3px;
}
```

- [ ] **Step 3: Viết `src/sidepanel/ui/scan-panel.ts`**

```ts
import type { ScanProgress } from '../../core/scanner'

export interface ScanPanel {
  onScan(handler: () => void): void
  onStop(handler: () => void): void
  setFolderLabel(text: string): void
  setBusy(busy: boolean): void
  update(p: ScanProgress): void
}

export function createScanPanel(root: Document): ScanPanel {
  const scanBtn = root.getElementById('scan-btn') as HTMLButtonElement
  const stopBtn = root.getElementById('stop-btn') as HTMLButtonElement
  const box = root.getElementById('scan-progress') as HTMLElement
  const fill = root.getElementById('scan-bar-fill') as HTMLElement
  const status = root.getElementById('scan-status') as HTMLElement
  const label = root.getElementById('folder-label') as HTMLElement

  return {
    onScan(handler) { scanBtn.addEventListener('click', handler) },
    onStop(handler) { stopBtn.addEventListener('click', handler) },

    setFolderLabel(text) { label.textContent = text },

    setBusy(busy) {
      scanBtn.disabled = busy
      stopBtn.hidden = !busy
      box.hidden = !busy
    },

    update(p) {
      const pct = p.total === 0 ? 100 : Math.round((p.done + p.failed) * 100 / p.total)
      fill.style.width = `${pct}%`

      const parts = [`${p.done + p.failed}/${p.total} ảnh`]
      if (p.skipped > 0) parts.push(`${p.skipped} đã quét trước đó`)
      if (p.failed > 0) parts.push(`${p.failed} lỗi`)
      status.textContent = parts.join(' · ')
    },
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add src/sidepanel/index.html src/sidepanel/styles.css src/sidepanel/ui/scan-panel.ts
git commit -m "feat: khung side panel và giao diện tiến độ quét"
```

---

### Task 15: Vùng thả ảnh mẫu và chọn khuôn mặt

Ảnh mẫu có nhiều hơn một khuôn mặt là chuyện thường gặp, không phải ngoại lệ hiếm. Không xử lý là extension chọn nhầm người và cho ra kết quả sai hoàn toàn.

**Files:**
- Create: `src/sidepanel/ui/sample-picker.ts`

- [ ] **Step 1: Viết `src/sidepanel/ui/sample-picker.ts`**

```ts
import type { DetectedFace } from '../../shared/types'

export interface SamplePicker {
  onFiles(handler: (files: File[]) => void): void
  showFaceChoices(
    faces: { face: DetectedFace; thumbUrl: string }[],
    onPick: (index: number) => void,
  ): void
  hideFaceChoices(): void
  reset(): void
}

export function createSamplePicker(root: Document): SamplePicker {
  const zone = root.getElementById('drop-zone') as HTMLElement
  const input = root.getElementById('file-input') as HTMLInputElement
  const choices = root.getElementById('face-choices') as HTMLElement
  const list = root.getElementById('face-choice-list') as HTMLElement

  let handler: ((files: File[]) => void) | null = null

  zone.addEventListener('click', () => input.click())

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
    onFiles(h) { handler = h },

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

    hideFaceChoices() { choices.hidden = true },

    reset() {
      list.replaceChildren()
      choices.hidden = true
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
```

- [ ] **Step 2: Kiểm tra kiểu**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 3: Commit**

```bash
git add src/sidepanel/ui/sample-picker.ts
git commit -m "feat: vùng thả ảnh mẫu và giao diện chọn đúng khuôn mặt khách"
```

---

### Task 16: Lưới kết quả, thanh trượt và tải ZIP

**Files:**
- Create: `src/sidepanel/ui/results-grid.ts`, `src/core/zip.ts`

- [ ] **Step 1: Viết `src/sidepanel/ui/results-grid.ts`**

```ts
import { gridThumbnailUrl } from '../../core/drive-urls'
import type { Match } from '../../shared/types'

export interface ResultsGrid {
  render(matches: Match[]): void
  onThresholdChange(handler: (value: number) => void): void
  onDownload(handler: (selected: Match[]) => void): void
  setThreshold(value: number): void
  show(): void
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
    count.textContent = `${current.length - unselected.size}/${current.length} ảnh đã chọn`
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

  downloadBtn.addEventListener('click', () => {
    // Gán trong onDownload bên dưới.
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
      downloadBtn.disabled = matches.length === 0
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

    show() { section.hidden = false },
  }
}
```

- [ ] **Step 2: Viết `src/core/zip.ts`**

```ts
import { zip } from 'fflate'
import { fetchOriginal } from './drive-client'
import { mapWithLimit } from '../shared/concurrency'
import type { Match } from '../shared/types'

/**
 * Tải ảnh gốc của các ảnh đã chọn rồi đóng thành một file ZIP.
 * Dùng mức nén 0 vì JPEG đã nén sẵn — nén lại chỉ tốn thời gian mà gần như
 * không giảm được dung lượng.
 */
export async function downloadAsZip(
  matches: Match[],
  token: string,
  zipName: string,
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const files: Record<string, [Uint8Array, { level: 0 }]> = {}
  const used = new Set<string>()
  let done = 0

  await mapWithLimit(matches, 4, async (m) => {
    const blob = await fetchOriginal(m.fileId, token)
    const bytes = new Uint8Array(await blob.arrayBuffer())

    // Drive cho phép trùng tên file trong cùng folder, ZIP thì không.
    let name = m.name
    let n = 2
    while (used.has(name)) {
      const dot = m.name.lastIndexOf('.')
      name = dot === -1 ? `${m.name} (${n})` : `${m.name.slice(0, dot)} (${n})${m.name.slice(dot)}`
      n++
    }
    used.add(name)

    files[name] = [bytes, { level: 0 }]
    onProgress(++done, matches.length)
  })

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    zip(files, { level: 0 }, (err, data) => (err ? reject(err) : resolve(data)))
  })

  const url = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }))
  await chrome.downloads.download({ url, filename: zipName, saveAs: true })
  // Chờ Chrome đọc xong blob trước khi thu hồi URL.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
```

- [ ] **Step 3: Kiểm tra kiểu**

Run: `npm run typecheck`
Expected: không có lỗi.

- [ ] **Step 4: Commit**

```bash
git add src/sidepanel/ui/results-grid.ts src/core/zip.ts
git commit -m "feat: lưới kết quả với thanh trượt độ chặt và tải ZIP"
```

---

### Task 17: Nối tất cả lại trong `main.ts`

**Files:**
- Create: `src/sidepanel/main.ts`

- [ ] **Step 1: Viết `src/sidepanel/main.ts`**

```ts
import { getToken, withToken } from '../core/auth'
import { openCache, type PhotoCache } from '../core/cache'
import { listImages, fetchImageBlob } from '../core/drive-client'
import { buildQuery, rank, DEFAULT_THRESHOLD } from '../core/matcher'
import { scanFolder } from '../core/scanner'
import { downloadAsZip } from '../core/zip'
import { createScanPanel } from './ui/scan-panel'
import { createSamplePicker, cropFaceToDataUrl } from './ui/sample-picker'
import { createResultsGrid } from './ui/results-grid'
import type { DetectedFace, Match, PhotoRecord } from '../shared/types'
import type { WorkerRequest, WorkerResponse } from '../engine/face-worker'

const DETECT_SIZE = 1024

const scanPanel = createScanPanel(document)
const samplePicker = createSamplePicker(document)
const resultsGrid = createResultsGrid(document)
const errorEl = document.getElementById('error') as HTMLElement
const sampleSection = document.getElementById('sample-section') as HTMLElement

let cache: PhotoCache
let folderId: string | null = null
let records: PhotoRecord[] = []
let query: Float32Array | null = null
let abort: AbortController | null = null

function showError(msg: string): void {
  errorEl.textContent = msg
  errorEl.hidden = false
}

function clearError(): void {
  errorEl.hidden = true
}

// --- Cầu nối tới Web Worker ---------------------------------------------

const worker = new Worker(new URL('./face-worker.js', import.meta.url), { type: 'module' })
const pending = new Map<number, (faces: DetectedFace[]) => void>()
const rejects = new Map<number, (err: Error) => void>()
let nextId = 1

const workerReady = new Promise<void>((resolve) => {
  worker.addEventListener('message', (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data
    if (msg.type === 'ready') return resolve()
    if (msg.type === 'result') {
      pending.get(msg.id)?.(msg.faces)
    } else {
      rejects.get(msg.id)?.(new Error(msg.message))
    }
    pending.delete(msg.id)
    rejects.delete(msg.id)
  })
})

worker.postMessage({
  type: 'init',
  baseUrl: chrome.runtime.getURL(''),
} satisfies WorkerRequest)

function detectFaces(bitmap: ImageBitmap): Promise<DetectedFace[]> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, resolve)
    rejects.set(id, reject)
    worker.postMessage({ type: 'detect', id, bitmap } satisfies WorkerRequest, [bitmap])
  })
}

// --- Quét folder ---------------------------------------------------------

async function runScan(): Promise<void> {
  if (!folderId) return showError('Hãy mở một folder trên Drive rồi bấm nút "Tìm ảnh khách".')

  clearError()
  abort = new AbortController()
  scanPanel.setBusy(true)

  try {
    await workerReady
    const token = await getToken()

    await scanFolder(
      folderId,
      {
        listImages: (id) => listImages(id, token),
        fetchBitmap: async (file) => {
          const blob = await fetchImageBlob(file, token, DETECT_SIZE)
          return createImageBitmap(blob)
        },
        detectFaces,
        alreadyScanned: (id) => cache.scannedFileIds(id),
        save: (record) => cache.put(record),
      },
      (p) => scanPanel.update(p),
      abort.signal,
    )

    records = await cache.getByFolder(folderId)
    sampleSection.hidden = false
  } catch (err) {
    showError(`Quét thất bại: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    scanPanel.setBusy(false)
    abort = null
  }
}

// --- Ảnh mẫu -------------------------------------------------------------

async function handleSampleFiles(files: File[]): Promise<void> {
  clearError()
  samplePicker.hideFaceChoices()

  try {
    await workerReady
    const perFile: { faces: DetectedFace[]; bitmap: ImageBitmap }[] = []

    for (const file of files.slice(0, 2)) {
      const bitmap = await createImageBitmap(file)
      // detectFaces chuyển quyền sở hữu bitmap sang worker, nên cần một bản
      // thứ hai giữ lại ở đây để cắt ảnh cho người dùng chọn mặt.
      const forCrop = await createImageBitmap(file)
      const faces = await detectFaces(bitmap)
      perFile.push({ faces, bitmap: forCrop })
    }

    const total = perFile.reduce((n, p) => n + p.faces.length, 0)
    if (total === 0) {
      return showError('Ảnh mẫu không rõ mặt. Hãy chọn ảnh khác thấy rõ khuôn mặt hơn.')
    }

    // Ảnh mẫu nào cũng chỉ có đúng một mặt: dùng luôn, không cần hỏi.
    if (perFile.every((p) => p.faces.length === 1)) {
      applyQuery(perFile.map((p) => p.faces[0]!.embedding))
      perFile.forEach((p) => p.bitmap.close())
      return
    }

    // Có ảnh nhiều mặt: hỏi người dùng đâu là khách, dựa trên ảnh mẫu đầu tiên.
    const first = perFile[0]!
    samplePicker.showFaceChoices(
      first.faces.map((face) => ({
        face,
        thumbUrl: cropFaceToDataUrl(first.bitmap, face.box),
      })),
      (index) => {
        applyQuery([first.faces[index]!.embedding])
        samplePicker.hideFaceChoices()
        perFile.forEach((p) => p.bitmap.close())
      },
    )
  } catch (err) {
    showError(`Không xử lý được ảnh mẫu: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function applyQuery(embeddings: Float32Array[]): void {
  query = buildQuery(embeddings)
  resultsGrid.setThreshold(DEFAULT_THRESHOLD)
  refreshResults(DEFAULT_THRESHOLD)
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
  try {
    await withToken((token) =>
      downloadAsZip(selected, token, `findfacedrive-${selected.length}-anh.zip`, () => {}),
    )
  } catch (err) {
    showError(`Tải xuống thất bại: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// --- Khởi động -----------------------------------------------------------

async function init(): Promise<void> {
  cache = await openCache()

  const { activeFolderId } = await chrome.storage.session.get('activeFolderId')
  folderId = (activeFolderId as string | undefined) ?? null

  if (folderId) {
    scanPanel.setFolderLabel(`Folder: ${folderId}`)
    records = await cache.getByFolder(folderId)
    if (records.length > 0) {
      sampleSection.hidden = false
      scanPanel.update({ total: records.length, done: records.length, failed: 0, skipped: 0 })
    }
  }

  scanPanel.onScan(() => void runScan())
  scanPanel.onStop(() => abort?.abort())
  samplePicker.onFiles((files) => void handleSampleFiles(files))
  resultsGrid.onThresholdChange(refreshResults)
  resultsGrid.onDownload((selected) => void handleDownload(selected))
}

void init()
```

- [ ] **Step 2: Xoá listener rỗng thừa trong `results-grid.ts`**

Trong `src/sidepanel/ui/results-grid.ts`, xoá khối này (nó chỉ là chỗ giữ tạm và giờ đã có `onDownload` thay thế):

```ts
  downloadBtn.addEventListener('click', () => {
    // Gán trong onDownload bên dưới.
  })
```

- [ ] **Step 3: Chạy toàn bộ test và kiểm tra kiểu**

Run: `npm test && npm run typecheck`
Expected: tất cả test PASS, không có lỗi kiểu.

- [ ] **Step 4: Build thử**

Run: `npm run build`
Expected: in ra `Build xong -> dist/` (có thể kèm cảnh báo chưa cấu hình OAUTH_CLIENT_ID — đúng như mong đợi ở bước này).

- [ ] **Step 5: Commit**

```bash
git add src/sidepanel/main.ts src/sidepanel/ui/results-grid.ts
git commit -m "feat: nối các thành phần side panel thành luồng hoàn chỉnh"
```

---

### Task 18: Hướng dẫn tạo OAuth Client ID

Đây là rào cản lớn nhất giữa người dùng và lần chạy đầu tiên, nên tính là hạng mục công việc thật chứ không phải phụ lục.

**Files:**
- Create: `docs/setup-oauth.md`
- Modify: `README.md`

- [ ] **Step 1: Viết `docs/setup-oauth.md`**

````markdown
# Tạo OAuth Client ID cho FindFaceDrive

Làm một lần duy nhất, khoảng 10 phút. Hoàn toàn miễn phí.

Extension cần quyền đọc folder ảnh trên Drive của bạn. Google bắt buộc mỗi
ứng dụng phải có "Client ID" riêng. Vì extension này chạy trên máy bạn chứ
không phải dịch vụ của ai, bạn tự tạo Client ID của chính mình — nghĩa là dữ
liệu không đi qua tay bên thứ ba nào.

## Bước 1 — Build và cài extension để lấy Item ID

```bash
npm install
npm run models
npm run build
```

1. Mở Chrome, vào `chrome://extensions`.
2. Bật **Developer mode** (góc trên bên phải).
3. Bấm **Load unpacked**, chọn thư mục `dist` trong dự án này.
4. Chép lại chuỗi **ID** hiện dưới tên extension (dạng 32 chữ cái).

> Giữ nguyên vị trí thư mục dự án. Chrome sinh ID từ đường dẫn thư mục, di
> chuyển đi nơi khác là ID đổi và bạn phải làm lại bước 3.

## Bước 2 — Tạo project trên Google Cloud

1. Vào https://console.cloud.google.com/
2. Bấm ô chọn project ở thanh trên cùng, chọn **New Project**.
3. Đặt tên `FindFaceDrive`, bấm **Create**.

## Bước 3 — Bật Google Drive API

1. Vào **APIs & Services → Library**.
2. Tìm "Google Drive API", bấm vào rồi bấm **Enable**.

## Bước 4 — Cấu hình màn hình đồng ý

1. Vào **APIs & Services → OAuth consent screen**.
2. Chọn **External**, bấm **Create**.
3. Điền tên ứng dụng `FindFaceDrive`, email hỗ trợ và email liên hệ là email
   của bạn. Bấm **Save and Continue**.
4. Ở bước Scopes, bấm **Save and Continue** (bỏ qua).
5. Ở bước **Test users**, bấm **Add Users**, nhập chính email Google bạn dùng
   để mở Drive. Bấm **Save and Continue**.

> Bước 5 là bắt buộc. Ứng dụng ở trạng thái Testing chỉ cho phép các tài khoản
> có trong danh sách này đăng nhập. Thiếu bước này bạn sẽ gặp lỗi
> "access_denied" khi đăng nhập.

## Bước 5 — Tạo Client ID

1. Vào **APIs & Services → Credentials**.
2. Bấm **Create Credentials → OAuth client ID**.
3. Application type chọn **Chrome Extension**.
4. Ô **Item ID** dán chuỗi ID bạn chép ở Bước 1.
5. Bấm **Create** và chép lại Client ID (dạng `xxxx.apps.googleusercontent.com`).

## Bước 6 — Đưa Client ID vào dự án

Tạo file `.env.local` ở thư mục gốc dự án:

```
OAUTH_CLIENT_ID=xxxxxxxxxxxx.apps.googleusercontent.com
```

Build lại rồi nạp lại extension:

```bash
npm run build
```

Quay lại `chrome://extensions`, bấm nút tải lại (↻) trên thẻ FindFaceDrive.

## Kiểm tra

Mở một folder ảnh trên Drive. Nút **🔍 Tìm ảnh khách** hiện ở góc dưới bên
phải. Bấm vào, panel mở ra bên phải, bấm **Quét folder** — Google sẽ hỏi bạn
cho phép truy cập Drive. Đồng ý là xong.

## Gặp lỗi?

| Thông báo | Nguyên nhân | Cách sửa |
|---|---|---|
| `access_denied` | Email chưa nằm trong Test users | Làm lại Bước 4 mục 5 |
| `bad client id` | Item ID không khớp, hoặc quên build lại | Kiểm tra ID ở `chrome://extensions`, chạy lại `npm run build` |
| `Chưa cấu hình OAUTH_CLIENT_ID` khi build | Thiếu file `.env.local` | Làm lại Bước 6 |
| Không thấy nút trên Drive | Extension chưa nạp lại sau khi build | Bấm ↻ ở `chrome://extensions` rồi tải lại tab Drive |
````

- [ ] **Step 2: Viết lại `README.md`**

```markdown
# FindFaceDrive

Tìm ảnh của một người trong folder Google Drive bằng khuôn mặt.

Dành cho người chụp ảnh sự kiện: thay vì mở từng ảnh trong folder hàng nghìn
tấm để tìm ảnh của một khách, thả 1–2 ảnh mẫu của khách đó vào và nhận về
toàn bộ ảnh có mặt họ.

## Điểm chính

- **Chạy hoàn toàn trên máy bạn.** Không có server, ảnh khách không gửi đi đâu.
- **Quét một lần, tìm nhiều lần.** Folder 1000 ảnh quét mất khoảng 3–5 phút,
  sau đó mỗi khách tìm ra trong dưới 1 giây.
- **Miễn phí.** Không API tính tiền, không đăng ký dịch vụ.

## Cài đặt

```bash
npm install
npm run models   # tải model nhận diện, ~16MB, một lần
npm run build
```

Sau đó làm theo [docs/setup-oauth.md](docs/setup-oauth.md) để tạo Client ID
và nạp extension vào Chrome.

## Cách dùng

1. Mở folder ảnh trên Google Drive.
2. Bấm nút **🔍 Tìm ảnh khách** ở góc dưới bên phải.
3. Bấm **Quét folder** và chờ (chỉ lần đầu với mỗi folder).
4. Kéo thả 1–2 ảnh mẫu của khách vào panel.
5. Kéo thanh trượt để nới hoặc siết kết quả, chọn ảnh, bấm tải ZIP.

## Phát triển

```bash
npm run dev        # build lại tự động khi sửa code
npm test           # chạy test
npm run typecheck  # kiểm tra kiểu
```

Thiết kế: [docs/superpowers/specs/](docs/superpowers/specs/)
```

- [ ] **Step 3: Commit**

```bash
git add docs/setup-oauth.md README.md
git commit -m "docs: hướng dẫn tạo OAuth Client ID và cách dùng"
```

---

### Task 19: Hiệu chỉnh ngưỡng bằng dữ liệu thật

Ngưỡng `DEFAULT_THRESHOLD = 0.35` đang là giá trị phỏng đoán. Task này biến nó thành con số có căn cứ. **Không được coi Giai đoạn 1 là xong khi chưa làm bước này.**

**Files:**
- Create: `scripts/calibrate.mjs`
- Modify: `src/core/matcher.ts` (chỉ sửa hằng số `DEFAULT_THRESHOLD`)

- [ ] **Step 1: Chuẩn bị dữ liệu có nhãn**

Cần người dùng cung cấp một folder trên máy theo cấu trúc sau, lấy từ chính ảnh sự kiện thật:

```
calibration/
├── mau/
│   ├── khach1.jpg          ảnh check-in của khách 1
│   └── khach2.jpg
└── kiemtra/
    ├── khach1_001.jpg      ảnh sự kiện CÓ mặt khách 1
    ├── khach1_002.jpg
    ├── khach2_001.jpg
    └── khac_001.jpg        ảnh KHÔNG có mặt khách nào ở trên
```

Quy ước tên: phần trước dấu `_` đầu tiên là nhãn. Nhãn `khac` nghĩa là ảnh
không chứa khách nào trong `mau/`. Cần tối thiểu 20 ảnh trong `kiemtra/`,
trong đó ít nhất 5 ảnh nhãn `khac` — không có ảnh âm thì không đo được tỉ lệ
báo nhầm và ngưỡng chọn ra sẽ vô nghĩa.

- [ ] **Step 2: Viết `scripts/calibrate.mjs`**

Script chạy trong Chrome chứ không phải Node, vì engine cần `OffscreenCanvas`
và `createImageBitmap`. Nó tạo một trang HTML tạm để chạy engine thật.

```js
import { writeFile } from 'node:fs/promises'

const PAGE = `<!doctype html>
<html><body>
<input id="pick" type="file" webkitdirectory directory multiple />
<pre id="out">Chọn thư mục calibration/ ở trên.</pre>
<script type="module">
import { initEngine, detectAndEmbed } from '../dist/sidepanel/engine.js'
import { buildQuery, cosine } from '../dist/sidepanel/matcher.js'

const out = document.getElementById('out')
document.getElementById('pick').addEventListener('change', async (e) => {
  await initEngine('../dist/')
  const files = [...e.target.files]

  const samples = new Map()
  for (const f of files.filter(f => f.webkitRelativePath.includes('/mau/'))) {
    const faces = await detectAndEmbed(await createImageBitmap(f))
    if (faces.length !== 1) { out.textContent += \`\\nBỎ QUA \${f.name}: có \${faces.length} mặt\\n\`; continue }
    samples.set(f.name.replace(/\\.[^.]+$/, ''), buildQuery([faces[0].embedding]))
  }

  const scores = []
  for (const f of files.filter(f => f.webkitRelativePath.includes('/kiemtra/'))) {
    const label = f.name.split('_')[0]
    const faces = await detectAndEmbed(await createImageBitmap(f))
    for (const [name, query] of samples) {
      const best = faces.length ? Math.max(...faces.map(fa => cosine(query, fa.embedding))) : -1
      scores.push({ file: f.name, sample: name, score: best, positive: label === name })
    }
  }

  let report = 'ngưỡng\\tprecision\\trecall\\tF1\\n'
  for (let t = 0.20; t <= 0.60; t += 0.01) {
    const tp = scores.filter(s => s.score >= t && s.positive).length
    const fp = scores.filter(s => s.score >= t && !s.positive).length
    const fn = scores.filter(s => s.score < t && s.positive).length
    const p = tp + fp === 0 ? 0 : tp / (tp + fp)
    const r = tp + fn === 0 ? 0 : tp / (tp + fn)
    const f1 = p + r === 0 ? 0 : 2 * p * r / (p + r)
    report += \`\${t.toFixed(2)}\\t\${p.toFixed(3)}\\t\${r.toFixed(3)}\\t\${f1.toFixed(3)}\\n\`
  }
  out.textContent = report
})
</script>
</body></html>`

await writeFile('dist/calibrate.html', PAGE)
console.log('Đã tạo dist/calibrate.html')
console.log('Mở chrome-extension://<EXTENSION_ID>/calibrate.html rồi chọn thư mục calibration/')
```

- [ ] **Step 3: Thêm entry engine và matcher vào build script**

Trang hiệu chỉnh cần import trực tiếp hai module này. Thêm hai dòng vào mảng
`builds` trong `scripts/build.mjs`:

```js
  { entryPoints: ['src/engine/engine.ts'], outfile: `${DIST}/sidepanel/engine.js`, format: 'esm' },
  { entryPoints: ['src/core/matcher.ts'], outfile: `${DIST}/sidepanel/matcher.js`, format: 'esm' },
```

Và thêm `calibrate.html` vào `web_accessible_resources` trong `src/manifest.json`:

```json
  "web_accessible_resources": [
    { "resources": ["models/*", "ort/*", "calibrate.html"], "matches": ["https://drive.google.com/*"] }
  ]
```

- [ ] **Step 4: Chạy hiệu chỉnh**

Run: `npm run build && node scripts/calibrate.mjs`

Mở `chrome-extension://<EXTENSION_ID>/calibrate.html`, chọn thư mục `calibration/`.

Expected: bảng bốn cột ngưỡng / precision / recall / F1.

- [ ] **Step 5: Chọn ngưỡng và cập nhật hằng số**

Chọn ngưỡng theo tiêu chí đã thống nhất trong spec: **ưu tiên recall cao**
(sót ảnh của khách là hỏng việc; thừa vài ảnh sai thì người dùng nhìn lưới
loại ngay được). Cụ thể: lấy ngưỡng cao nhất mà recall vẫn ≥ 0.95, trừ khi
tại đó precision tụt dưới 0.5 thì lấy ngưỡng có F1 cao nhất.

Sửa `src/core/matcher.ts`, thay dòng hằng số và cả comment giải thích:

```ts
/**
 * Hiệu chỉnh ngày 2026-08-26 trên <N> ảnh sự kiện có nhãn.
 * Tại ngưỡng này: precision <P>, recall <R>.
 */
export const DEFAULT_THRESHOLD = 0.00 // <- thay bằng giá trị đo được
```

- [ ] **Step 6: Chạy lại toàn bộ test**

Run: `npm test`
Expected: tất cả PASS. Test của `matcher` truyền ngưỡng tường minh nên không phụ thuộc hằng số này.

- [ ] **Step 7: Commit**

```bash
git add scripts/calibrate.mjs scripts/build.mjs src/manifest.json src/core/matcher.ts
git commit -m "feat: hiệu chỉnh ngưỡng so khớp bằng ảnh sự kiện thật"
```

---

### Task 20: Kiểm thử đầu-cuối trên folder thật

**Files:** không sửa file nào — đây là bước xác minh.

- [ ] **Step 1: Build sạch và nạp lại extension**

Run: `npm run build`

Vào `chrome://extensions`, bấm ↻ trên thẻ FindFaceDrive.

- [ ] **Step 2: Kiểm tra từng hạng mục trên folder sự kiện thật**

Mở folder ảnh thật trên Drive và xác nhận từng điểm:

- [ ] Nút "🔍 Tìm ảnh khách" hiện ở góc dưới bên phải
- [ ] Chuyển sang folder khác thì nút vẫn còn và trỏ đúng folder mới
- [ ] Vào "Shared with me" (không phải folder cụ thể) thì nút biến mất
- [ ] Bấm nút mở được side panel
- [ ] Bấm "Quét folder" hiện màn hình đồng ý của Google ở lần đầu
- [ ] Thanh tiến độ chạy, số ảnh tăng dần
- [ ] Đóng panel giữa chừng rồi mở lại, bấm quét tiếp — số "đã quét trước đó" khớp với số đã xong
- [ ] Quét xong lần hai gần như tức thì
- [ ] Thả một ảnh mẫu một-mặt: ra kết quả ngay không hỏi gì
- [ ] Thả một ảnh mẫu nhiều-mặt: hiện các mặt để chọn, chọn xong ra kết quả đúng người
- [ ] Thả một ảnh không có mặt người: báo lỗi rõ ràng, không treo
- [ ] Kéo thanh trượt: số kết quả đổi ngay, không có độ trễ
- [ ] Bấm vào một ô ảnh: ô đó mờ đi, số đã chọn giảm
- [ ] Bấm "Tải ZIP": Chrome hỏi nơi lưu, file ZIP mở ra đúng số ảnh đã chọn và đúng ảnh gốc độ phân giải đầy đủ

- [ ] **Step 3: Ghi lại số đo thực tế**

Ghi vào phần cuối `README.md`, mục mới:

```markdown
## Số đo thực tế

Đo trên folder sự kiện thật ngày <ngày>:

- Số ảnh: <N>
- Thời gian quét lần đầu: <T>
- Thời gian tìm một khách sau khi đã quét: <T>
- Dung lượng cache: <MB>
```

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: số đo thực tế trên folder sự kiện"
```

---

## Tự soát kế hoạch

**Đối chiếu với spec — mọi mục đều có task thực hiện:**

| Mục spec | Task |
|---|---|
| §5 Cache tách chi phí quét khỏi chi phí tìm | 6, 10 |
| §6 Side panel giữ tiến trình quét | 14, 17 |
| §6 Service worker chỉ giữ token | 12 |
| §6 Chống mất tiến độ, quét tiếp được | 10 (test), 20 (xác minh) |
| §7.1 Drive client, phân trang, ba tầng dự phòng URL | 3, 4 |
| §7.2 SCRFD + căn chỉnh + ArcFace | 7, 8, 9 |
| §7.2 Không bật COEP, WebGPU rồi lùi về WASM | 9 |
| §7.3 Cosine, gộp mẫu, điểm cao nhất trong ảnh nhóm | 5 |
| §7.4 IndexedDB, vô hiệu hoá theo engineVersion | 6 |
| §7.5 Điều phối, 6 luồng song song, lỗi từng ảnh riêng | 2, 10 |
| §7.6 Thả ảnh mẫu, chọn mặt, lưới, thanh trượt | 14, 15, 16, 17 |
| §8 OAuth chỉ-đọc, tài liệu hướng dẫn | 12, 18 |
| §10 Xử lý lỗi (401, 429, ảnh hỏng, mẫu không mặt, HEIC) | 2, 4, 10, 12, 17 |
| §11 Test tự động | 2–8, 10, 11 |
| §11 Hiệu chỉnh ngưỡng bằng dữ liệu thật | 19 |
| §11 Kiểm thử thủ công | 20 |
| §12 Phạm vi Giai đoạn 1 | toàn bộ |

Không có mục nào trong Giai đoạn 1 bị bỏ sót. Giai đoạn 2 (tạo folder Drive) và
Giai đoạn 3 (lọc trên UI Drive) nằm ngoài kế hoạch này theo đúng thiết kế.

**Quét chỗ để trống:** không có "TBD"/"TODO"/"xử lý lỗi phù hợp". Hai chỗ duy
nhất có giá trị chờ điền là `DEFAULT_THRESHOLD` và bảng số đo thực tế — cả hai
đều có task riêng (19 và 20) quy định rõ cách tính ra giá trị đó, chứ không
phải để mặc cho người triển khai tự đoán.

**Nhất quán kiểu:** `DriveFile`, `DetectedFace`, `StoredFace`, `PhotoRecord`,
`Match`, `ENGINE_VERSION` định nghĩa một lần ở Task 1 và mọi task sau dùng đúng
tên trường đó. `l2normalize`/`cosine`/`buildQuery`/`rank` đặt tên ở Task 5, dùng
lại ở Task 9, 17, 19 không đổi. `ScanDeps` ở Task 10 khớp chính xác với object
truyền vào ở Task 17. `WorkerRequest`/`WorkerResponse` ở Task 9 khớp với cầu nối
worker ở Task 17.

**Một điểm cần lưu ý khi triển khai:** Task 16 tạo một listener rỗng cho nút tải
xuống rồi Task 17 Step 2 xoá nó đi. Đây là chủ ý — Task 16 phải chạy độc lập
được, còn cách nối cuối cùng chỉ rõ ràng khi đã có `main.ts`. Đừng bỏ qua bước
xoá, nếu không nút sẽ có hai listener.
