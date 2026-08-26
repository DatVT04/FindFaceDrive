# Gửi FindFaceDrive cho người khác

## Phần bạn làm (một lần cho mỗi người)

Thêm email Google của họ vào danh sách được phép:

1. Vào https://console.cloud.google.com/auth/audience — nhớ chọn đúng project
   `FindFaceDrive` ở thanh trên cùng.
2. Kéo xuống mục **Test users** → **ADD USERS** → nhập email của họ → **SAVE**.

Thiếu bước này họ sẽ gặp `access_denied` mà thông báo không nói lý do.

Giới hạn 100 người. Muốn bỏ giới hạn thì phải đưa app sang In production, mà
quyền `drive.readonly` bị Google xếp loại restricted nên đòi thẩm định an ninh
CASA của bên thứ ba — tốn tiền thật và mất hàng tháng. Với nhu cầu nội bộ thì
không đáng.

## Phần bạn gửi

```bash
npm run build && npm run package
```

Được file `FindFaceDrive-v0.1.0.zip` (khoảng 21MB). Gửi kèm phần hướng dẫn bên
dưới. Đừng gửi thư mục `keys/` — đó là khoá riêng của bạn.

Người nhận **không cần** làm gì trong Google Cloud, không cần cài Node, không
cần build. Client ID đã nằm sẵn trong extension.

---

# Hướng dẫn cài (gửi phần này cho người nhận)

## Cài

1. Giải nén file zip ra một thư mục. **Để nguyên chỗ đó, đừng xoá hay di
   chuyển** — Chrome đọc trực tiếp từ thư mục này mỗi lần chạy.
2. Mở Chrome, gõ `chrome://extensions` vào thanh địa chỉ.
3. Bật **Chế độ dành cho nhà phát triển** (góc trên bên phải).
4. Bấm **Tải tiện ích đã giải nén**, chọn thư mục vừa giải nén.

## Dùng

1. Mở folder ảnh trên Google Drive.
2. Bấm nút **🔍 Tìm ảnh khách** ở góc dưới bên phải.
3. Bấm **Quét folder**. Lần đầu Google sẽ hỏi quyền — xem mục dưới.
4. Quét xong, kéo thả 1–2 ảnh của người cần tìm vào panel.
5. Kéo thanh **Độ chặt** để nới hoặc siết kết quả, rồi bấm **Tải ảnh đã chọn**.

Chỉ phải quét mỗi folder một lần. Tìm người tiếp theo trong cùng folder là ra
ngay lập tức.

## Màn hình "Google hasn't verified this app"

Bấm chữ **Continue** nhỏ bên trái, không phải nút xanh "Back to safety".

Đây là màn hình chuẩn cho mọi ứng dụng chưa qua thẩm định của Google. Ứng dụng
ở đây là công cụ nội bộ, chỉ xin quyền **đọc** Drive và không sửa xoá được gì.
Ảnh không được gửi đi đâu cả — nhận diện chạy hoàn toàn trên máy bạn.

## Gặp lỗi

| Thông báo | Cách xử lý |
|---|---|
| `access_denied` | Email của bạn chưa có trong danh sách cho phép. Báo người gửi thêm vào. |
| Quét đứng im ở 0 | Đợi 30 giây, panel sẽ báo lý do cụ thể. |
| Yêu cầu đăng nhập lại sau vài ngày | Bình thường. Google giới hạn hạn dùng token với app đang ở trạng thái thử nghiệm. Bấm Quét lại và đồng ý là xong. |
| Nút Tìm ảnh khách không hiện | Tải lại trang Drive (F5). |
