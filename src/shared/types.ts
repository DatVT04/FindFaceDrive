export interface DriveFile {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  thumbnailLink?: string
}

/** Một khuôn mặt vừa được engine phát hiện, kèm vector đặc trưng. */
export interface DetectedFace {
  /** [x1, y1, x2, y2] theo toạ độ pixel của ảnh gốc đưa vào. */
  box: [number, number, number, number]
  /** 5 điểm mốc: mắt trái, mắt phải, mũi, khoé miệng trái, khoé miệng phải. */
  landmarks: [number, number][]
  detScore: number
  /** 512 chiều, đã chuẩn hoá L2. */
  embedding: Float32Array
}

/** Khuôn mặt ở dạng lưu trong IndexedDB (bỏ landmarks cho gọn). */
export interface StoredFace {
  box: [number, number, number, number]
  detScore: number
  embedding: Float32Array
}

export interface PhotoRecord {
  fileId: string
  folderId: string
  name: string
  modifiedTime: string
  faces: StoredFace[]
  engineVersion: string
  scannedAt: number
}

export interface Match {
  fileId: string
  name: string
  /** Cosine similarity cao nhất trong số các mặt của ảnh này. */
  score: number
  box: [number, number, number, number]
}

/** Phiên bản engine. Đổi giá trị này là toàn bộ cache cũ bị coi như chưa quét. */
export const ENGINE_VERSION = 'buffalo_s@1'
