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
  /** Thư mục trực tiếp chứa ảnh. */
  folderId: string
  /**
   * folderId của thư mục chứa ảnh và của mọi thư mục cha đã biết, tính ngược
   * lên tới gốc của lần quét.
   *
   * Nhờ danh sách này mà mở thư mục cha hay mở đúng thư mục con đều tìm ra ảnh,
   * không phải quét lại. Nếu chỉ lưu một folderId thì quét từ ngoài xong vào
   * trong sẽ thấy trống trơn, và ngược lại.
   */
  folderIds: string[]
  name: string
  /** Đường dẫn thư mục tính từ gốc lần quét, ví dụ "DAY 1/Check In". Rỗng nếu ảnh nằm ngay ở gốc. */
  folderPath: string
  /**
   * Đường dẫn tính từ từng thư mục trong folderIds. Cùng một ảnh, đứng ở thư
   * mục sự kiện thì nó nằm trong "DAY 1", còn đứng ngay trong DAY 1 thì không
   * cần nhãn gì. Ảnh quét từ trước bản 0.3.1 chưa có, quét lại là được điền.
   */
  folderPaths?: Record<string, string>
  modifiedTime: string
  faces: StoredFace[]
  engineVersion: string
  scannedAt: number
}

export interface Match {
  fileId: string
  name: string
  /** Thư mục con chứa ảnh, để phân biệt khi quét nhiều ngày cùng lúc. Rỗng nếu ở ngay gốc. */
  folderPath: string
  /** Cosine similarity cao nhất trong số các mặt của ảnh này. */
  score: number
  box: [number, number, number, number]
}

/** Phiên bản engine. Đổi giá trị này là toàn bộ cache cũ bị coi như chưa quét. */
export const ENGINE_VERSION = 'buffalo_s@1'
