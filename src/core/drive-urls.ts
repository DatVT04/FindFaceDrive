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
