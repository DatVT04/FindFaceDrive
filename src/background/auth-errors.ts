/**
 * Dịch lỗi đăng nhập của Google thành việc cần làm.
 *
 * Nguyên văn của Google là tiếng Anh và nói về khái niệm nội bộ của họ
 * ("bad client id", "access_denied"). Người nhận extension không có cách nào
 * suy ra phải làm gì từ mấy chữ đó — mà mấy lỗi này lại là những lỗi họ gặp
 * nhiều nhất, ngay lần chạy đầu tiên.
 */
export function explainAuthError(raw: string, extensionId: string): string {
  const lower = raw.toLowerCase()

  if (lower.includes('bad client id')) {
    return (
      'Cấu hình Google chưa khớp với extension này. Người quản lý cần vào ' +
      'console.cloud.google.com/auth/clients, mở client loại Chrome Extension ' +
      `và sửa Item ID thành đúng ${extensionId}. ` +
      'Báo lại cho người đã gửi bạn extension này.'
    )
  }

  if (lower.includes('access_denied') || lower.includes('not granted')) {
    return (
      'Tài khoản Google của bạn chưa nằm trong danh sách được phép dùng. ' +
      'Báo người đã gửi bạn extension này thêm email của bạn vào mục ' +
      'Test users trong Google Cloud.'
    )
  }

  if (lower.includes('user did not approve') || lower.includes('user cancel')) {
    return 'Bạn đã bấm huỷ ở màn hình đăng nhập. Bấm Quét folder lại và chọn Cho phép.'
  }

  if (lower.includes('redirect_uri_mismatch')) {
    return (
      'Cấu hình Google cho Brave/Edge chưa khớp. Người quản lý cần vào ' +
      'console.cloud.google.com/auth/clients, mở client loại Ứng dụng web và thêm ' +
      `URI chuyển hướng https://${extensionId}.chromiumapp.org/`
    )
  }

  if (lower.includes('authorization page could not be loaded')) {
    return 'Không mở được trang đăng nhập Google. Kiểm tra mạng, tắt chặn quảng cáo cho accounts.google.com rồi thử lại.'
  }

  if (lower.includes('network')) {
    return 'Không kết nối được tới Google. Kiểm tra mạng rồi thử lại.'
  }

  // Không nhận ra thì trả nguyên văn — thà khó đọc còn hơn giấu mất thông tin
  // duy nhất có thể lần ra nguyên nhân.
  return raw
}
