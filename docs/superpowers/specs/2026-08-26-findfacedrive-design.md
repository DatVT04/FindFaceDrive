# FindFaceDrive — Thiết kế

Ngày: 2026-08-26
Trạng thái: Đã duyệt (chờ review spec)

## 1. Bối cảnh & vấn đề

Người dùng là bên chụp ảnh sự kiện. Ảnh được giao qua Google Drive, mỗi sự kiện một folder chứa hàng trăm đến hàng nghìn file JPG (ví dụ `ẢNH SỰ KIỆN 25.08 HN / Check In`). Khi một khách hỏi "ảnh của tôi đâu", hiện tại phải mở từng ảnh dò bằng mắt. Việc này không mở rộng được theo số khách.

Đặc thù ảnh làm bài toán khó hơn mức trung bình:

- Khách chủ yếu là người Việt/châu Á.
- Nhiều khách mặc trang phục giống nhau (đồng phục sự kiện) — tín hiệu ngoài khuôn mặt gần như vô dụng.
- Có ảnh nhóm nhiều người, khuôn mặt phía sau nhỏ.
- Backdrop đỏ gắt, ám màu da mạnh.

## 2. Mục tiêu

Extension Chrome cho phép: mở một folder Drive, thả 1–2 ảnh mẫu của một khách, nhận về danh sách ảnh có mặt khách đó, rồi tải xuống hoặc chia sẻ.

Tiêu chí thành công:

- Quét folder 1000 ảnh xong trong dưới ~5 phút, **một lần duy nhất**.
- Sau khi đã quét, tìm một khách bất kỳ trả kết quả dưới 1 giây.
- Ngưỡng mặc định ưu tiên tỉ lệ sót thấp (recall cao); ảnh sai có thể chấp nhận vì người dùng nhìn lưới là loại ngay được.
- Ảnh khách không rời khỏi máy người dùng.

## 3. Không làm (non-goals)

- **Không** làm chế độ quét hàng loạt từ folder Check In để tự phân nhóm toàn bộ khách. Đã cân nhắc và loại khỏi phạm vi; kiến trúc không cần chuẩn bị trước cho nó.
- **Không** hỗ trợ HEIC, RAW, video.
- **Không** làm backend/server. Không có thành phần nào chạy ngoài máy người dùng.
- **Không** publish lên Chrome Web Store trong phạm vi này (cài dạng unpacked).

## 4. Các quyết định đã chốt

| # | Quyết định | Lựa chọn | Lý do |
|---|---|---|---|
| 1 | Nơi chạy nhận diện | Local trong trình duyệt | Miễn phí, ảnh khách không rời máy, không cần server |
| 2 | Cách đọc ảnh từ Drive | Google Drive API + OAuth (client ID của chính người dùng) | Lấy đủ danh sách không cần scroll, ảnh độ phân giải cao, không vỡ khi Google đổi UI |
| 3 | Đầu ra | Cả ba: lưới + ZIP, tạo folder Drive, lọc trên UI Drive | Chia làm 3 giai đoạn theo thứ tự rủi ro tăng dần |
| 4 | Cách dùng | Upload ảnh mẫu từng khách | Đúng nhu cầu thực tế, phạm vi gọn |
| 5 | Mô hình AI | InsightFace bản nhẹ `buffalo_s` (~16MB) | Cân bằng dung lượng / tốc độ / độ chính xác |
| 6 | Phạm vi quyền OAuth | GĐ1 chỉ-đọc; nâng quyền ghi khi dùng tính năng GĐ2 | Ít quyền nhất có thể tại mỗi thời điểm |

## 5. Ý tưởng cốt lõi

**Tách rời chi phí quét khỏi chi phí tìm.**

Quét folder một lần, trích vector đặc trưng (embedding 512 chiều) của từng khuôn mặt trong từng ảnh, lưu vào IndexedDB theo `fileId`. Từ đó trở đi, tìm một khách chỉ là phép so sánh vector với vector trong bộ nhớ — không đụng lại tới ảnh, không gọi mạng. Đây là lý do thao tác lặp lại (khách thứ 2, thứ 50) gần như tức thời.

## 6. Kiến trúc

Chrome Extension Manifest V3.

```
┌─ Content script (drive.google.com) ─────────┐
│  Chèn nút "Tìm ảnh khách" vào Drive         │
│  Đọc folderId từ URL                        │
│  GĐ3: ẩn/hiện ô ảnh trên lưới Drive         │
└──────────────┬──────────────────────────────┘
               │ chrome.runtime message
┌──────────────▼──────────────────────────────┐
│  Side panel (giao diện chính + điều phối)   │
│  ├─ scanner.ts   điều phối quét, resume     │
│  ├─ matcher.ts   cosine, gộp mẫu, lọc       │
│  ├─ cache.ts     IndexedDB                  │
│  └─ ui/*.ts      lưới, slider, chọn mặt     │
└────┬───────────────────────┬────────────────┘
     │                       │
┌────▼─────────────┐  ┌──────▼──────────────┐
│ Web Worker       │  │ Service worker      │
│ face-engine.ts   │  │ OAuth token         │
│ (onnxruntime-web)│  │ (chrome.identity)   │
└──────────────────┘  └─────────────────────┘
                              │
                    ┌─────────▼──────────┐
                    │ drive-client.ts    │
                    │ Drive REST API v3  │
                    └────────────────────┘
```

**Vì sao giao diện nằm ở side panel chứ không phải popup:** popup đóng ngay khi người dùng bấm ra ngoài, sẽ giết tiến trình quét dài vài phút. Side panel tồn tại đến khi người dùng chủ động đóng.

**Vì sao điều phối quét nằm ở side panel chứ không phải service worker:** service worker MV3 bị Chrome kill sau khoảng 30 giây rảnh, không phù hợp với vòng lặp dài. Service worker chỉ giữ một việc duy nhất là token.

**Chống mất tiến độ:** sau mỗi ảnh, kết quả được ghi ngay vào IndexedDB. Nếu người dùng đóng panel giữa chừng, lần sau `scanner` chỉ xử lý những `fileId` chưa có trong cache.

## 7. Các module

Mỗi module có một trách nhiệm, giao tiếp qua interface rõ ràng, test được độc lập.

### 7.1 `core/drive-client.ts`

```ts
interface DriveFile {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  thumbnailLink?: string
}

listImages(folderId: string, token: string): AsyncIterable<DriveFile>
fetchImageBitmap(file: DriveFile, token: string, size: number): Promise<ImageBitmap>
fetchOriginal(fileId: string, token: string): Promise<Blob>
createFolder(name: string, token: string): Promise<string>                    // GĐ2
copyFile(fileId: string, toFolderId: string, token: string): Promise<void>    // GĐ2
makeLinkShareable(fileId: string, token: string): Promise<string>             // GĐ2
```

Chi tiết:

- Liệt kê bằng `files.list` với `q="'<folderId>' in parents and mimeType contains 'image/' and trashed=false"`, `pageSize=1000`, `fields=nextPageToken,files(id,name,mimeType,modifiedTime,thumbnailLink)`, `supportsAllDrives=true`, `includeItemsFromAllDrives=true`. Trả về dạng async iterable để `scanner` bắt đầu xử lý ngay từ trang đầu, không phải chờ liệt kê hết.
- Ảnh dùng để nhận diện lấy từ `thumbnailLink` sau khi thay hậu tố kích thước (`=s220` thành `=s1024`). Dự phòng nếu link hỏng: `https://drive.google.com/thumbnail?id=<id>&sz=w1024`. Dự phòng cuối: `files.get?alt=media` (ảnh gốc, chậm).
- Ảnh gốc **chỉ** tải khi người dùng bấm tải xuống, và chỉ những ảnh đã chọn.

### 7.2 `core/face-engine.ts` (chạy trong Web Worker)

```ts
interface DetectedFace {
  box: [number, number, number, number]
  landmarks: [number, number][]   // 5 điểm
  detScore: number
  embedding: Float32Array         // 512 chiều, đã chuẩn hoá L2
}

init(): Promise<void>
detectAndEmbed(bitmap: ImageBitmap): Promise<DetectedFace[]>
```

- Phát hiện mặt: `det_500m.onnx` (SCRFD-500M, khoảng 2.5MB). Đầu vào 1×3×640×640, chuẩn hoá `(px - 127.5) / 128`. Đầu ra ở 3 mức stride 8/16/32 gồm điểm tin cậy, hộp bao, 5 điểm mốc. NMS ngưỡng IoU 0.4, ngưỡng tin cậy 0.5.
- Căn chỉnh: biến đổi tương tự (Umeyama) từ 5 điểm mốc về bộ điểm tham chiếu chuẩn của ArcFace, xuất ảnh 112×112.
- Trích đặc trưng: `w600k_mbf.onnx` (MobileFaceNet, khoảng 13MB). Đầu vào 1×3×112×112 RGB, chuẩn hoá `(px - 127.5) / 127.5`. Đầu ra 512 chiều, chuẩn hoá L2 trước khi lưu.

**Về việc chọn execution provider — đây là một ràng buộc thật, không phải chi tiết vụn:** onnxruntime-web muốn chạy WASM đa luồng thì cần `SharedArrayBuffer`, mà cái đó đòi cross-origin isolation (COEP `require-corp`). Nhưng bật COEP sẽ chặn luôn việc tải ảnh thumbnail từ `lh3.googleusercontent.com` — chính thứ chúng ta cần. Hai yêu cầu này xung đột trực tiếp.

Cách giải: **không bật COEP.** Dùng WebGPU nếu máy hỗ trợ, không thì lùi về WASM SIMD đơn luồng. Chấp nhận chậm hơn, đổi lấy việc tải ảnh luôn hoạt động.

### 7.3 `core/matcher.ts`

```ts
buildQuery(faces: DetectedFace[]): Float32Array            // gộp nhiều ảnh mẫu
score(query: Float32Array, target: Float32Array): number   // cosine
rank(query: Float32Array, records: PhotoRecord[], threshold: number): Match[]
```

- Gộp ảnh mẫu: trung bình các vector (mỗi ảnh mẫu đóng góp cả bản gốc lẫn bản lật gương), rồi chuẩn hoá L2 lại. Nhiều ảnh mẫu cho kết quả ổn định hơn hẳn một ảnh.
- Điểm của một tấm ảnh = **điểm cao nhất** trong số các khuôn mặt có trong ảnh đó.
- Vì vector đã chuẩn hoá L2, cosine rút gọn thành tích vô hướng.

**Ngưỡng mặc định:** đặt tạm 0.35, **bắt buộc phải hiệu chỉnh lại bằng dữ liệu thật** (mục 11). Đặt ngưỡng theo lý thuyết cho ảnh sự kiện thường lệch.

### 7.4 `core/cache.ts` (IndexedDB)

```ts
interface PhotoRecord {
  fileId: string          // khoá chính
  folderId: string        // có index
  name: string
  modifiedTime: string
  faces: { box: number[]; embedding: Float32Array; detScore: number }[]
  engineVersion: string   // vô hiệu hoá cache khi đổi model
  scannedAt: number
}
```

`engineVersion` gắn với tên và phiên bản model. Đổi model là toàn bộ record cũ bị coi như chưa quét — tránh trộn lẫn vector từ hai không gian đặc trưng khác nhau, thứ sẽ cho kết quả sai một cách âm thầm.

### 7.5 `core/scanner.ts`

Điều phối: liệt kê, lọc bỏ những gì đã có trong cache, tải ảnh (tối đa 6 request song song), đẩy qua worker, ghi cache, báo tiến độ. Bắt lỗi từng ảnh riêng: một ảnh hỏng không làm dừng cả mẻ.

### 7.6 Giao diện side panel

- Vùng thả ảnh mẫu (kéo–thả hoặc chọn file).
- Nếu ảnh mẫu chứa nhiều hơn một khuôn mặt: hiện các ô mặt đã cắt để người dùng bấm chọn đúng khách. Đây là trường hợp thường gặp, không phải ngoại lệ hiếm.
- Lưới kết quả: thumbnail, phần trăm độ giống, checkbox từng ảnh, chọn tất cả / bỏ chọn tất cả.
- Thanh trượt độ chặt: lọc lại tức thì từ dữ liệu đã có trong bộ nhớ, không quét lại.
- Thanh tiến độ khi quét, có nút dừng.

## 8. Quyền OAuth

- **GĐ1:** `https://www.googleapis.com/auth/drive.readonly`
- **GĐ2:** khi người dùng bấm "Tạo folder cho khách" lần đầu, gọi `chrome.identity.getAuthToken` với `https://www.googleapis.com/auth/drive` để xin nâng quyền tại đúng thời điểm cần.

Google không cung cấp phạm vi quyền hẹp hơn cho nhu cầu "vừa đọc folder người khác chia sẻ, vừa tạo file mới" — `drive.file` chỉ thấy được file do chính ứng dụng tạo, nên không dùng được để liệt kê folder có sẵn. Đây là giới hạn của Google, không phải lựa chọn thiết kế.

Người dùng tự tạo OAuth Client ID trong Google Cloud Console của mình. Cần một tài liệu hướng dẫn từng bước kèm ảnh chụp màn hình — coi đây là hạng mục công việc thật, vì đó là rào cản lớn nhất giữa người dùng và lần chạy đầu tiên.

## 9. Hiệu năng dự kiến

| Hạng mục | Ước tính |
|---|---|
| Tải model lần đầu | ~16MB, một lần |
| Tải ảnh (1024px) | ~100KB/ảnh, 6 luồng song song |
| Nhận diện + trích đặc trưng | ~100–150ms/ảnh (WASM SIMD), nhanh hơn nhiều nếu có WebGPU |
| **Quét 1000 ảnh lần đầu** | **~3–5 phút** |
| Tìm một khách sau khi đã quét | dưới 1 giây |
| Dung lượng cache | ~2KB/ảnh, 1000 ảnh khoảng 2MB |

## 10. Xử lý lỗi

| Tình huống | Cách xử lý |
|---|---|
| Token hết hạn (401) | `removeCachedAuthToken` rồi thử lại đúng một lần |
| Bị chặn do gọi quá nhanh (403/429) | Lùi theo cấp số nhân, tối đa 5 lần |
| Ảnh không phát hiện được mặt nào | Ghi `faces: []`, coi là quét xong — không phải lỗi |
| Ảnh hỏng / tải thất bại | Bỏ qua, đếm vào mục "lỗi", vẫn quét tiếp |
| Ảnh mẫu không có mặt nào | Báo ngay: "Ảnh mẫu không rõ mặt, chọn ảnh khác" |
| Ảnh mẫu có nhiều mặt | Hiện các mặt để người dùng chọn |
| Đóng panel giữa chừng | Lần sau quét tiếp từ chỗ dở |
| Folder rỗng / không có quyền | Thông báo rõ ràng, phân biệt hai trường hợp |
| HEIC/RAW | Bỏ qua ở bước lọc mimeType |

## 11. Kiểm thử

**Test tự động (Vitest):**

- `matcher`: cosine similarity, gộp vector nhiều ảnh mẫu, lọc theo ngưỡng, lấy điểm cao nhất trong ảnh nhóm.
- `drive-client`: phân trang qua nhiều `nextPageToken`, viết lại hậu tố kích thước thumbnail, chuỗi dự phòng khi link hỏng (fetch giả lập).
- `cache`: ghi/đọc, vô hiệu hoá theo `engineVersion`, logic bỏ qua ảnh đã quét.
- `face-engine`: căn chỉnh 5 điểm mốc cho ra ma trận biến đổi đúng với đầu vào đã biết trước.

**Hiệu chỉnh ngưỡng (bắt buộc, không phải tuỳ chọn):**
Cần một bộ 20–30 ảnh thật từ sự kiện của người dùng, đã gán nhãn ai là ai. Chạy engine trên bộ này, dựng đường cong precision/recall theo ngưỡng, chọn ngưỡng mặc định từ dữ liệu đó. Nếu thiếu bước này thì ngưỡng mặc định chỉ là phỏng đoán.

**Kiểm thử thủ công:** chạy trên folder sự kiện thật, đủ cả nghìn ảnh.

## 12. Giai đoạn

**GĐ1 — bản dùng được:** OAuth chỉ-đọc, hướng dẫn tạo Client ID, liệt kê folder, engine nhận diện, cache, quét có resume, upload ảnh mẫu, chọn mặt, lưới kết quả, thanh trượt, tải ZIP.

**GĐ2:** tạo folder trên Drive, copy ảnh đã chọn vào, đặt quyền chia sẻ, trả link. Kèm bước nâng quyền OAuth.

**GĐ3:** lọc ẩn ảnh ngay trên giao diện Drive. Để cuối cùng vì phụ thuộc vào DOM của Drive — phần dễ hỏng nhất khi Google cập nhật giao diện.

## 13. Rủi ro

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Model nhẹ không đủ chính xác với ảnh nhóm / mặt nghiêng | Cao | Hiệu chỉnh ngưỡng bằng dữ liệu thật; kiến trúc cho phép đổi sang bản `buffalo_l` chỉ bằng việc thay file model và đổi `engineVersion` |
| `thumbnailLink` bị Google đổi định dạng hoặc chặn CORS | Trung bình | Ba tầng dự phòng đã thiết kế sẵn (mục 7.1) |
| Rào cản tự tạo OAuth Client ID | Trung bình | Tài liệu hướng dẫn từng bước có ảnh, tính là hạng mục công việc |
| WASM đơn luồng chậm hơn kỳ vọng | Trung bình | Cache khiến chi phí này chỉ trả một lần cho mỗi folder; WebGPU khi có sẵn |
| DOM của Drive thay đổi | Cao nhưng chỉ ảnh hưởng GĐ3 | Cô lập ở GĐ3; GĐ1 và GĐ2 không phụ thuộc DOM |

## 14. Công nghệ

TypeScript, esbuild (build script tự viết), `onnxruntime-web` (chạy model), `fflate` (nén ZIP), Vitest (test). Không dùng framework UI — giao diện đủ đơn giản để viết tay và giữ cho gói nhẹ.

Chọn esbuild thay vì Vite vì extension MV3 có bốn loại entry với yêu cầu định dạng khác nhau: service worker phải là ES module, content script phải là một file IIFE duy nhất (Chrome nạp nó vào trang chủ nhà nên không có cơ chế import), side panel và Web Worker là ES module. Vite cần plugin bên thứ ba mới xử lý được tổ hợp này, và plugin đó là một phụ thuộc hay vỡ theo phiên bản. Một script esbuild khoảng 40 dòng làm đúng việc cần làm và không phụ thuộc ai.
