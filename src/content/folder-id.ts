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
