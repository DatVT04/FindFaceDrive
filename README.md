<div align="center">

# 🔍 FindFaceDrive

### Tìm ảnh của một người trong folder Google Drive bằng khuôn mặt

Thay vì mở từng ảnh trong folder hàng nghìn tấm để tìm ảnh của một khách,<br/>
thả 1–2 ảnh mẫu vào và nhận về toàn bộ ảnh có mặt họ.

<br/>

[![Tải về](https://img.shields.io/badge/⬇%20T%E1%BA%A2I%20V%E1%BB%80-FindFaceDrive.zip-1a73e8?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/DatVT04/FindFaceDrive/releases/latest/download/FindFaceDrive.zip)

![Phiên bản](https://img.shields.io/github/v/release/DatVT04/FindFaceDrive?label=phi%C3%AAn%20b%E1%BA%A3n&color=1a73e8)
![Chrome](https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Chạy cục bộ](https://img.shields.io/badge/%E1%BA%A2nh%20kh%C3%B4ng%20r%E1%BB%9Di%20m%C3%A1y%20b%E1%BA%A1n-00897B)
![Miễn phí](https://img.shields.io/badge/Mi%E1%BB%85n%20ph%C3%AD-43A047)

</div>

---

> [!IMPORTANT]
> **Trước khi cài, nhắn email Google của bạn cho người đã giới thiệu công cụ này.**
> Họ phải cấp quyền cho email đó thì bạn mới dùng được. Bỏ qua bước này thì cài
> đúng hết vẫn gặp lỗi `access_denied` mà không hiểu vì sao.

## ✨ Điểm chính

| | |
|---|---|
| 🔒 **Ảnh không rời máy bạn** | Không có server. Nhận diện chạy ngay trong trình duyệt. |
| ⚡ **Quét một lần, tìm nhiều lần** | Folder 1000 ảnh quét ~3–5 phút. Từ khách thứ hai trở đi: dưới 1 giây. |
| 💸 **Miễn phí** | Không API tính tiền, không đăng ký dịch vụ. |
| 🖥️ **Windows và macOS** | Đã kiểm chứng trên 3 máy Windows và 1 máy Mac. |

---

# 👤 Dành cho người dùng

## Cài đặt

**1.** [Tải `FindFaceDrive.zip`](https://github.com/DatVT04/FindFaceDrive/releases/latest/download/FindFaceDrive.zip) rồi giải nén.

**2.** Chuyển thư mục vừa giải nén ra khỏi Downloads — ví dụ vào Documents.

**3.** Mở **Chrome**, gõ vào thanh địa chỉ: `chrome://extensions`

**4.** Bật **Chế độ dành cho nhà phát triển** *(Developer mode)* — công tắc góc trên bên phải.

**5.** Bấm **Tải tiện ích đã giải nén** *(Load unpacked)*, chọn thư mục ở bước 2.

> [!WARNING]
> **Đừng xoá thư mục đó sau khi cài.** Chrome đọc trực tiếp từ nó mỗi lần chạy,
> không sao chép đi đâu cả. Xoá là extension chết.
>
> **Đừng dùng nút `Code → Download ZIP`** ở đầu trang GitHub — đó là mã nguồn,
> Chrome không nhận. Chỉ dùng đúng nút Tải về ở trên.

<details>
<summary><b>Chrome hỏi gì đó về "Google hasn't verified this app"?</b></summary>

<br/>

Bấm chữ **Continue** nhỏ bên trái, **không** bấm nút xanh "Back to safety".

Đây là màn hình chuẩn của Google cho mọi ứng dụng chưa qua thẩm định — mà ứng
dụng ở đây là công cụ nội bộ do chính người gửi bạn tạo ra. Nó chỉ xin quyền
**đọc** Drive, không sửa hay xoá được gì, và ảnh không được gửi đi đâu.

</details>

## Cách dùng

1. Mở folder ảnh trên Google Drive
2. Bấm nút xanh **🔍 Tìm ảnh khách** ở góc dưới bên phải
3. Kéo thả 1–5 ảnh mẫu của **cùng một khách** vào panel. Folder chưa quét thì tool tự quét, kể cả các folder con, và ảnh của khách hiện dần ra *(chỉ lần đầu với mỗi folder — đóng panel giữa chừng cũng không sao, lần sau quét tiếp từ chỗ dở)*
4. Kéo thanh **Độ chặt** để nới hoặc siết kết quả, chọn ảnh, bấm **Tải ảnh** rồi chọn thư mục lưu trên máy. Ảnh gốc được lưu giữ nguyên các thư mục con như trên Drive

💡 Bấm nút **⛶** trên một ô ảnh để xem ảnh to, có khung khoanh đúng khuôn mặt đã
khớp và ô phóng to riêng khuôn mặt đó. Dùng `←` `→` để lật ảnh, `Space` để
chọn/bỏ chọn, `Esc` để đóng.

💡 Muốn quét sẵn từ trước khi có ảnh khách thì bấm **Quét thư mục**. Sang folder khác
lúc đang quét cũng được: lượt cũ chạy nốt, folder mới tự xếp hàng.

## Gặp lỗi?

| Thông báo | Nguyên nhân | Cách xử lý |
|---|---|---|
| `access_denied` | Email chưa được cấp quyền | Nhắn email Google của bạn cho người quản lý |
| `bad client id` | Cấu hình Google chưa khớp | Báo người quản lý, kèm mã extension |
| Quét đứng im ở 0 | — | Đợi 30 giây, panel sẽ báo lý do cụ thể |
| Không thấy nút Tìm ảnh khách | Content script chưa nạp | Tải lại trang Drive (F5) |
| Cài xong extension biến mất | Thư mục giải nén đã bị xoá hoặc di chuyển | Giải nén lại và cài lại |

---

# 🛠️ Dành cho người quản lý

## Cấp quyền cho người dùng mới

> [!NOTE]
> **Đây là bước hay quên nhất.** Không có nó, người nhận cài đúng hết vẫn gặp
> `access_denied`, và thông báo đó không hề nói lý do.

Mỗi người dùng mới, làm một lần:

**1.** Vào **https://console.cloud.google.com/auth/audience**

**2.** Kiểm tra thanh trên cùng đang ở đúng project **FindFaceDrive**

**3.** Kéo xuống mục **Test users** → bấm **ADD USERS**

**4.** Nhập email Google của họ *(đúng email họ dùng để mở Drive)* → **SAVE**

**5.** Gửi họ [link tải](https://github.com/DatVT04/FindFaceDrive/releases/latest/download/FindFaceDrive.zip) và mục [Dành cho người dùng](#-dành-cho-người-dùng) ở trên

Giới hạn **100 người**. Muốn bỏ giới hạn thì phải đưa app sang *In production*,
mà quyền `drive.readonly` bị Google xếp loại **restricted** nên đòi thẩm định an
ninh CASA của bên thứ ba — tốn tiền thật và mất hàng tháng. Với nhu cầu nội bộ
thì không đáng.

## Phát hành bản mới

```bash
npm run build && npm run package
```

Tạo release trên GitHub, đính kèm **đúng file `FindFaceDrive.zip`** *(giữ nguyên
tên — đó là thứ giữ cho link tải không bao giờ đổi)*.

> [!CAUTION]
> **Giữ kỹ thư mục `keys/`.** Nó cố ý không lên git, nên GitHub không phải bản
> sao lưu cho nó. Mất file `keys/extension-key.pem` là mất ID cố định của
> extension, và mọi máy đã cài sẽ phải đăng ký lại Item ID rồi cài lại từ đầu.

<details>
<summary><b>Cập nhật extension đã cài trên máy</b></summary>

<br/>

Nếu `manifest.json` có thay đổi, **bấm nút ↻ là không đủ** — Chrome giữ nguyên
ID đã cấp cho thẻ extension đó và chỉ nạp lại mã bên trong. Phải **Xoá** thẻ
extension rồi **Tải tiện ích đã giải nén** lại từ đầu.

Đổi ID đồng nghĩa với việc kho dữ liệu đã quét (gắn theo ID) coi như mới, nên
phải quét lại folder một lần.

</details>

---

# ⚙️ Cách nó hoạt động

**Ý tưởng cốt lõi: tách chi phí quét khỏi chi phí tìm.**

```mermaid
flowchart LR
    A["📁 Folder Drive<br/>hàng nghìn ảnh"] -->|"quét MỘT lần<br/>~3 phút"| B["🧠 Nhận diện<br/>trong trình duyệt"]
    B --> C[("💾 Vector khuôn mặt<br/>lưu trong máy")]
    D["🖼️ Ảnh mẫu<br/>của khách"] --> E{{"So khớp<br/>vector"}}
    C --> E
    E -->|"dưới 1 giây"| F["✅ Ảnh của khách"]
```

Quét folder một lần, trích "dấu vân tay khuôn mặt" *(vector 512 chiều)* của từng
mặt trong từng ảnh, lưu vào IndexedDB theo `fileId`. Từ đó tìm một khách chỉ là
phép so sánh vector với vector trong bộ nhớ — không đụng lại tới ảnh, không gọi
mạng. Đó là lý do khách thứ hai trở đi ra kết quả gần như tức thì.

<details>
<summary><b>Chi tiết kỹ thuật</b></summary>

<br/>

Nhận diện dùng InsightFace `buffalo_s` chạy qua onnxruntime-web:

| Bước | Model | Chi tiết |
|---|---|---|
| Phát hiện mặt | SCRFD-500M | 640×640, trả về hộp bao + 5 điểm mốc |
| Căn chỉnh | — | Biến đổi tương tự về khung chuẩn ArcFace 112×112 |
| Trích đặc trưng | MobileFaceNet | Vector 512 chiều, chuẩn hoá L2 |
| So khớp | — | Cosine similarity; điểm của ảnh = điểm cao nhất trong các mặt |

Dùng **WebGPU** nếu máy hỗ trợ, không thì lùi về **WASM SIMD** đơn luồng.
Không bật cross-origin isolation: nó cho phép WASM đa luồng nhưng lại chặn việc
tải ảnh thumbnail từ `lh3.googleusercontent.com` — hai yêu cầu xung đột trực tiếp,
và tải được ảnh quan trọng hơn.

Suy luận **xếp hàng chạy lần lượt**: bản WASM asyncify không chịu được lời gọi
lồng nhau, sáu lời gọi đồng thời sẽ khoá chết nhau. Tầng quét vẫn tải 6 ảnh song
song — tải mới là chỗ nghẽn thật.

Để nhận diện, extension tải bản ảnh 1024px *(~100KB/ảnh)* chứ không tải ảnh gốc
*(~5MB/ảnh)*. Ảnh gốc chỉ tải khi bạn bấm tải xuống, và chỉ những ảnh đã chọn.

</details>

## 📊 Số đo đã kiểm chứng

Chạy thật trong Chrome với WebGPU, đo trên máy phát triển:

| Hạng mục | Đo được |
|---|---|
| Nạp 2 model | ~1.0 giây |
| Suy luận lần đầu *(gồm biên dịch shader)* | ~1.4 giây |
| Suy luận sau đó | ~430ms/ảnh |
| 6 lời gọi song song | 578ms *(sau khi sửa lỗi khoá chết)* |
| Dung lượng gói `dist/` | 41 MB *(nén còn 21 MB)* |

Thời gian quét thật thường bị chi phối bởi **tốc độ mạng** khi tải ảnh về, chứ
không phải bởi suy luận.

---

# 🚧 Trạng thái

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| **1** | Quét folder, tìm theo ảnh mẫu, tải ảnh gốc về máy | ✅ Dùng được |
| **2** | Tạo folder riêng cho khách trên Drive, trả link chia sẻ | ⬜ Chưa làm |
| **3** | Lọc ẩn ảnh ngay trên giao diện Drive | ⬜ Chưa làm |

> [!NOTE]
> **Ngưỡng so khớp mặc định vẫn là giá trị phỏng đoán.** Chưa được hiệu chỉnh
> bằng ảnh sự kiện thật, nên chưa ai biết tỉ lệ sót và tỉ lệ nhầm thực tế là bao
> nhiêu. Xem mục [Công cụ hiệu chỉnh](#-công-cụ-hiệu-chỉnh) bên dưới.

---

# 💻 Dành cho lập trình viên

<details>
<summary><b>Dựng từ mã nguồn</b></summary>

<br/>

Chỉ cần thiết khi bạn muốn sửa code hoặc dùng Client ID của riêng mình.

```bash
npm install        # cài phụ thuộc
npm run models     # tải 2 file model (~16MB), không nằm trong git
npm run build      # dựng vào dist/
```

Sau đó làm theo [docs/setup-oauth.md](docs/setup-oauth.md) để tạo Client ID và
nạp extension vào Chrome.

```bash
npm run dev        # dựng lại mỗi khi sửa file
npm test           # chạy bộ test
npm run typecheck  # kiểm tra kiểu
npm run package    # đóng dist/ thành FindFaceDrive.zip để phát hành
npm run gen-key    # sinh khoá ID cố định (chỉ chạy MỘT lần cho cả dự án)
```

</details>

<details>
<summary><b>Kiến trúc</b></summary>

<br/>

Chrome Extension Manifest V3.

| Thành phần | Vai trò |
|---|---|
| **Content script** | Chèn nút vào Drive, đọc folderId từ URL, vẽ lớp xem ảnh to |
| **Side panel** | Giao diện chính và điều phối quét — dùng panel chứ không dùng popup vì popup đóng là chết tiến trình quét dài vài phút |
| **Web Worker** | Chạy onnxruntime-web, tách khỏi luồng chính để giao diện không đứng |
| **Service worker** | Chỉ giữ một việc: lấy OAuth token. MV3 kill nó sau ~30 giây rảnh nên không giao việc dài |
| **IndexedDB** | Cache vector theo `fileId`, có `engineVersion` để đổi model là tự coi như chưa quét |

Thiết kế và kế hoạch đầy đủ: [docs/superpowers/](docs/superpowers/)

</details>

## 🎯 Công cụ hiệu chỉnh

Sau khi nạp extension, mở `chrome-extension://<EXTENSION_ID>/calibrate.html`.
Trang này có bốn việc:

| # | Mục | Dùng khi nào |
|---|---|---|
| 1 | **Kiểm tra engine** | Có gì đó không hoạt động — chạy cái này trước tiên |
| 1b | **Kiểm tra chạy song song** | Nghi engine treo khi quét nhiều ảnh cùng lúc |
| 2 | **So hai ảnh bất kỳ** | Muốn cảm nhận ngưỡng nào là hợp lý |
| 3 | **Hiệu chỉnh ngưỡng** | Có bộ ảnh đã gán nhãn, muốn bảng precision/recall |

<details>
<summary><b>Chuẩn bị bộ ảnh có nhãn cho mục 3</b></summary>

<br/>

Giữ nguyên tên file gốc, chỉ cần kéo thả vào thư mục con:

```
calibration/
├── mau/
│   ├── khach1.jpg          ← 1 ảnh rõ mặt mỗi khách, đúng 1 khuôn mặt
│   └── khach2.jpg
└── kiemtra/
    ├── khach1/             ← mọi ảnh CÓ khach1
    ├── khach2/
    └── khac/               ← ảnh KHÔNG có ai trong số trên
```

Chọn 5 khách đa dạng: người hay đứng một mình, người chỉ có trong ảnh tập thể,
người đeo kính, người hay quay nghiêng. Mỗi khách 15–20 ảnh, cộng ~30 ảnh vào
`khac/`.

</details>

---

<div align="center">
<sub>Nhận diện khuôn mặt chạy hoàn toàn trên máy bạn. Không có server, không có ảnh nào được gửi đi.</sub>
</div>
