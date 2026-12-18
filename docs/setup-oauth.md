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

Đi thẳng tới https://console.cloud.google.com/projectcreate

Đặt tên `FindFaceDrive`, Location để **No organization**, bấm **CREATE**.

> Nút tạo project nằm sau **tên project ở thanh trên cùng** (cạnh chữ Google
> Cloud). Nó trông như nhãn tên chứ không giống nút bấm nên rất dễ bỏ qua —
> bấm vào đó rồi tìm **NEW PROJECT** ở góc trên bên phải hộp thoại.

**Sau khi tạo xong, nhớ chuyển sang project mới** (bấm lại nút tên project mà
chọn). Kiểm tra thanh địa chỉ có `?project=findfacedrive-...` rồi hãy đi tiếp.
Quên bước này thì các bước sau sẽ cấu hình nhầm vào project khác, và triệu
chứng lúc đó rất khó lần ra.

Đừng dùng lại project có sẵn của công ty: nó lẫn với hệ thống đang chạy thật,
và nếu project đó bị Google hạn chế thì extension chết theo.

## Bước 3 — Bật Google Drive API

Đi thẳng tới https://console.cloud.google.com/apis/library/drive.googleapis.com
rồi bấm **ENABLE**. Kiểm tra lại tên project trên thanh trên cùng trước khi bấm.

## Bước 4 — Cấu hình OAuth

Vào **Google Auth Platform** (tìm trong ô Search, hoặc menu ☰ → *APIs &
Services → OAuth consent screen* cũng dẫn tới đây). Ở project mới sẽ có nút
**GET STARTED**:

1. **App name**: `FindFaceDrive`. **User support email**: email của bạn.
2. **Audience**: chọn **External**.
3. **Contact email**: email của bạn. Đồng ý điều khoản, bấm **CREATE**.

Rồi vào mục **Audience** ở menu bên trái, kéo xuống **Test users**, bấm
**ADD USERS**, nhập chính email Google bạn dùng để mở Drive, bấm **SAVE**.

> **Bước Test users là bắt buộc.** Ứng dụng ở trạng thái Testing chỉ cho phép
> các tài khoản trong danh sách này đăng nhập. Thiếu nó bạn sẽ gặp
> `access_denied`, và thông báo đó không hề nói lý do.

## Bước 5 — Tạo Client ID

1. Vào mục **Clients** ở menu bên trái của Google Auth Platform.
2. Bấm **CREATE CLIENT**.
3. Application type chọn **Chrome Extension**.
4. Ô **Item ID** dán chuỗi ID bạn chép ở Bước 1.
5. Bấm **CREATE** và chép lại Client ID (dạng `xxxx.apps.googleusercontent.com`).

> Google đã đổi giao diện phần này: màn hình "OAuth consent screen" gộp một
> trang trước đây nay tách thành **Branding** (tên app, email), **Audience**
> (External/Internal, test users), **Data Access** (scopes) và **Clients**
> (Client ID). Nếu bạn thấy giao diện cũ với các bước Save and Continue nối
> tiếp nhau thì nội dung cần điền vẫn y hệt, chỉ khác cách bày.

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

## Bước 7 — Client cho Brave, Edge, Cốc Cốc (không bắt buộc)

Client loại Chrome Extension ở Bước 5 chỉ đăng nhập được trên **Google Chrome**.
Trên Brave, Edge hay Cốc Cốc, Google chặn nó với lỗi `400: invalid_request`.
Muốn các trình duyệt đó dùng được thì tạo thêm một client nữa:

1. Vào [Clients](https://console.cloud.google.com/auth/clients), bấm **Create client**.
2. **Application type**: chọn **Web application**.
3. **Authorized redirect URIs**: thêm `https://<ITEM_ID>.chromiumapp.org/`
   (thay `<ITEM_ID>` bằng ID ở Bước 1, giữ dấu `/` cuối).
4. Bấm **Create**, chép Client ID (không cần Client secret).
5. Thêm một dòng vào `.env.local` rồi build lại:

```
OAUTH_WEB_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
```

Trên Google Chrome extension vẫn đăng nhập như cũ; client mới chỉ dùng khi chạy
trên trình duyệt khác. Danh sách Test users dùng chung cho cả hai client.

## Kiểm tra

Mở một folder ảnh trên Drive. Nút **🔍 Tìm ảnh khách** hiện ở góc dưới bên
phải. Bấm vào, panel mở ra bên phải, bấm **Quét thư mục** — Google sẽ hỏi bạn
cho phép truy cập Drive. Đồng ý là xong.

## Gặp lỗi?

| Thông báo | Nguyên nhân | Cách sửa |
|---|---|---|
| `access_denied` | Email chưa nằm trong Test users | Làm lại Bước 4 mục 5 |
| `bad client id` | Item ID không khớp, hoặc quên build lại | Kiểm tra ID ở `chrome://extensions`, chạy lại `npm run build` |
| `CẢNH BÁO: chưa có OAUTH_CLIENT_ID` khi build | Thiếu file `.env.local` | Làm lại Bước 6 |
| Không thấy nút trên Drive | Extension chưa nạp lại sau khi build | Bấm ↻ ở `chrome://extensions` rồi tải lại tab Drive |
| `400: invalid_request` trên Brave/Edge/Cốc Cốc | Bản build chưa có client Ứng dụng web | Làm Bước 7 |
| `redirect_uri_mismatch` | URI chuyển hướng ở Bước 7 sai ID hoặc thiếu `/` cuối | Sửa URI cho khớp `https://<ITEM_ID>.chromiumapp.org/` |
| `Thiếu model. Chạy npm run models trước.` | Chưa tải model | Chạy `npm run models` |

## Về quyền truy cập

Giai đoạn 1 chỉ xin quyền **chỉ đọc** Drive
(`https://www.googleapis.com/auth/drive.readonly`). Extension không thể sửa
hay xoá bất cứ thứ gì trên Drive của bạn.

Khi tính năng "tạo folder cho khách" được thêm ở Giai đoạn 2, extension sẽ hỏi
nâng quyền lên đọc-ghi tại đúng lúc bạn dùng tính năng đó. Google không cung
cấp mức quyền hẹp hơn cho việc vừa đọc folder người khác chia sẻ vừa tạo file
mới — đây là giới hạn của Google, không phải lựa chọn thiết kế.
