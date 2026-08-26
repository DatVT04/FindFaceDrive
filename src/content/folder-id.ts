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

/**
 * Rút tên folder từ tiêu đề tab Drive ("Check In - Google Drive").
 * Dùng để hiển thị tên người đọc được thay vì chuỗi folderId. Trả về null nếu
 * không rút được gì có nghĩa, để tầng gọi tự lùi về dùng folderId.
 */
export function folderLabelFromTitle(title: string | undefined): string | null {
  if (!title) return null
  // Drive dùng cả gạch ngang thường lẫn gạch en tuỳ ngôn ngữ giao diện. Dấu
  // phân cách là tuỳ chọn vì khi chưa vào folder nào, tiêu đề chỉ là
  // "Google Drive" trơn — cắt xong còn rỗng, đúng nghĩa không có tên folder.
  const name = title.replace(/(?:\s*[-–—]\s*)?Google Drive\s*$/, '').trim()
  return name.length > 0 ? name : null
}
