# FindFaceDrive

Tìm ảnh của một người trong folder Google Drive bằng khuôn mặt.

Dành cho người chụp ảnh sự kiện: thay vì mở từng ảnh trong folder hàng nghìn
tấm để tìm ảnh của một khách, thả 1–2 ảnh mẫu của khách đó vào và nhận về toàn
bộ ảnh có mặt họ.

## Điểm chính

- **Chạy hoàn toàn trên máy bạn.** Không có server, ảnh khách không gửi đi đâu.
- **Quét một lần, tìm nhiều lần.** Folder 1000 ảnh quét mất khoảng 3–5 phút,
  sau đó mỗi khách tìm ra trong dưới 1 giây.
- **Miễn phí.** Không API tính tiền, không đăng ký dịch vụ.

## Tải về dùng ngay

**[⬇ Tải FindFaceDrive.zip](https://github.com/DatVT04/FindFaceDrive/releases/latest/download/FindFaceDrive.zip)**

Rồi làm theo [hướng dẫn cài đặt](docs/chia-se.md#hướng-dẫn-cài-gửi-phần-này-cho-người-nhận)
— không cần cài Node, không cần biết lập trình.

Bạn phải được người quản lý thêm email Google vào danh sách cho phép trước,
nếu không sẽ gặp lỗi `access_denied`. Nhắn email của bạn cho người đã giới
thiệu công cụ này.

> Đừng dùng nút **Code → Download ZIP** ở đầu trang: đó là mã nguồn, không
> phải extension, tải về Chrome sẽ không nhận.

## Dựng từ mã nguồn

Chỉ cần thiết khi bạn muốn sửa code hoặc dùng Client ID của riêng mình.

```bash
npm install
npm run models
npm run build
```

Sau đó làm theo [docs/setup-oauth.md](docs/setup-oauth.md) để tạo Client ID và
nạp extension vào Chrome. Đóng gói để gửi cho người khác: `npm run package`.

## Cách dùng

1. Mở folder ảnh trên Google Drive.
2. Bấm nút **🔍 Tìm ảnh khách** ở góc dưới bên phải.
3. Bấm **Quét folder** và chờ (chỉ lần đầu với mỗi folder — đóng panel giữa
   chừng cũng không sao, lần sau quét tiếp từ chỗ dở).
4. Kéo thả 1–2 ảnh mẫu của khách vào panel.
5. Kéo thanh trượt để nới hoặc siết kết quả, chọn ảnh, bấm tải ZIP.

## Cách nó hoạt động

Quét folder một lần, trích "dấu vân tay khuôn mặt" (vector 512 chiều) của từng
mặt trong từng ảnh, lưu vào IndexedDB theo `fileId`. Từ đó tìm một khách chỉ là
phép so sánh vector với vector trong bộ nhớ — không đụng lại tới ảnh, không gọi
mạng. Đó là lý do khách thứ hai trở đi ra kết quả gần như tức thì.

Nhận diện dùng InsightFace `buffalo_sc` chạy qua onnxruntime-web: SCRFD-500M
phát hiện mặt và 5 điểm mốc, căn chỉnh về khung chuẩn 112×112, rồi MobileFaceNet
trích vector đặc trưng. Dùng WebGPU nếu máy hỗ trợ, không thì WASM.

Để nhận diện, extension tải bản ảnh 1024px (~100KB/ảnh) chứ không tải ảnh gốc
(~5MB/ảnh). Ảnh gốc chỉ tải khi bạn bấm tải xuống, và chỉ những ảnh bạn đã chọn.

## Trạng thái

Giai đoạn 1 (bản dùng được) đã xong về mặt code. **Ngưỡng so khớp mặc định vẫn
là giá trị phỏng đoán** — cần hiệu chỉnh bằng ảnh sự kiện thật trước khi tin
vào kết quả. Xem `docs/superpowers/plans/` Task 19.

Giai đoạn 2 (tạo folder cho khách trên Drive) và Giai đoạn 3 (lọc ẩn ảnh ngay
trên giao diện Drive) chưa làm.

## Phát triển

```bash
npm run dev
npm test
npm run typecheck
```

Thiết kế và kế hoạch: [docs/superpowers/](docs/superpowers/)

## Công cụ hiệu chỉnh

Sau khi nạp extension, mở `chrome-extension://<EXTENSION_ID>/calibrate.html`.
Trang này có ba việc:

1. **Kiểm tra engine** — xác nhận model nạp được và suy luận chạy được trên máy
   bạn. Chạy cái này trước tiên nếu có gì đó không hoạt động.
2. **So hai ảnh bất kỳ** — xem engine phát hiện được mấy mặt và độ giống giữa
   chúng. Cách nhanh nhất để cảm nhận ngưỡng nào hợp lý.
3. **Hiệu chỉnh ngưỡng** — chọn thư mục ảnh đã gán nhãn, nhận về bảng
   precision/recall theo từng ngưỡng kèm giá trị đề xuất.

## Số đo đã kiểm chứng

Engine đã chạy thật trong Chrome (WebGPU), đo trên máy phát triển:

| Hạng mục | Đo được |
|---|---|
| Nạp 2 model | ~1.0 giây |
| Suy luận lần đầu (gồm biên dịch shader) | ~1.4 giây |
| Suy luận sau đó | ~430ms/ảnh |
| Ước tính quét 1000 ảnh | ~2 phút (6 luồng song song) |
| Dung lượng gói `dist/` | 41 MB |

Thời gian quét thật thường bị chi phối bởi tốc độ mạng khi tải ảnh về chứ không
phải bởi suy luận.
