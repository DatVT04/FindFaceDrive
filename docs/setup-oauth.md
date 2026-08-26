# Tạo OAuth Client ID cho FindFaceDrive

Làm một lần duy nhất, khoảng 10 phút. Hoàn toàn miễn phí.

Extension cần quyền đọc folder ảnh trên Drive của bạn. Google bắt buộc mỗi ứng
dụng phải có "Client ID" riêng. Vì extension này chạy trên máy bạn chứ không
phải dịch vụ của ai, bạn tự tạo Client ID của chính mình — nghĩa là dữ liệu
không đi qua tay bên thứ ba nào.

## Bước 1 — Build và cài extension để lấy Item ID

```bash
npm install
npm run models
npm run build
```

1. Mở Chrome, vào `chrome://extensions`.
2. Bật **Developer mode** (góc trên bên phải).
3. Bấm **Load unpacked**, chọn thư mục `dist` trong dự án này.
4. Chép lại chuỗi **ID** hiện dưới tên extension (32 chữ cái thường).

> **Giữ nguyên vị trí thư mục dự án.** Chrome sinh ID từ đường dẫn thư mục.
> Di chuyển dự án sang chỗ khác là ID đổi, và bạn phải làm lại Bước 5.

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

> **Mục 5 là bắt buộc.** Ứng dụng ở trạng thái Testing chỉ cho phép các tài
> khoản có trong danh sách này đăng nhập. Thiếu bước này bạn sẽ gặp lỗi
> `access_denied` khi đăng nhập, và thông báo đó không nói rõ nguyên nhân.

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

Build lại:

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
| `CẢNH BÁO: chưa có OAUTH_CLIENT_ID` khi build | Thiếu file `.env.local` | Làm lại Bước 6 |
| Không thấy nút trên Drive | Extension chưa nạp lại sau khi build | Bấm ↻ ở `chrome://extensions` rồi tải lại tab Drive |
| `Thiếu model. Chạy npm run models trước.` | Chưa tải model | Chạy `npm run models` |

## Về quyền truy cập

Giai đoạn 1 chỉ xin quyền **chỉ đọc** Drive
(`https://www.googleapis.com/auth/drive.readonly`). Extension không thể sửa
hay xoá bất cứ thứ gì trên Drive của bạn.

Khi tính năng "tạo folder cho khách" được thêm ở Giai đoạn 2, extension sẽ hỏi
nâng quyền lên đọc-ghi tại đúng lúc bạn dùng tính năng đó. Google không cung
cấp mức quyền hẹp hơn cho việc vừa đọc folder người khác chia sẻ vừa tạo file
mới — đây là giới hạn của Google, không phải lựa chọn thiết kế.
