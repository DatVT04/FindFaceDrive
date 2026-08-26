export type Box = [number, number, number, number]

export interface BoxRect {
  left: string
  top: string
  width: string
  height: string
}

/**
 * Khung khoanh mặt, tính theo phần trăm kích thước ảnh.
 *
 * Dùng phần trăm chứ không dùng pixel để khung tự bám đúng khi ảnh co giãn
 * theo cửa sổ — không phải nghe sự kiện resize, không lệch khi người dùng thu
 * nhỏ trình duyệt.
 */
export function boxToPercent(box: Box, imgW: number, imgH: number): BoxRect {
  if (imgW <= 0 || imgH <= 0) {
    return { left: '0%', top: '0%', width: '0%', height: '0%' }
  }
  const [x1, y1, x2, y2] = box
  const pct = (n: number) => `${n * 100}%`
  return {
    left: pct(x1 / imgW),
    top: pct(y1 / imgH),
    width: pct((x2 - x1) / imgW),
    height: pct((y2 - y1) / imgH),
  }
}

export interface ZoomStyle {
  backgroundSize: string
  backgroundPosition: string
}

/**
 * Style để phóng to riêng khuôn mặt đã khớp vào một ô vuông cạnh `zoomPx`.
 *
 * Đây mới là thứ trả lời câu hỏi thật của người dùng — "có đúng người không" —
 * chứ ảnh toàn cảnh to hơn vẫn bắt người ta căng mắt tìm mặt trong ảnh tập thể.
 *
 * Cắt hình vuông quanh tâm khuôn mặt, nới thêm `padRatio` mỗi bên để còn thấy
 * tóc và cằm; thiếu chúng thì nhận mặt khó hơn hẳn. Ô cắt bị kẹp lại trong
 * biên ảnh nên mặt sát mép vẫn không lòi ra vùng trống.
 */
export function faceZoomStyle(
  box: Box,
  imgW: number,
  imgH: number,
  zoomPx: number,
  padRatio = 0.6,
): ZoomStyle {
  if (imgW <= 0 || imgH <= 0) {
    return { backgroundSize: 'cover', backgroundPosition: 'center' }
  }

  const [x1, y1, x2, y2] = box
  const side = Math.min(
    Math.max(x2 - x1, y2 - y1) * (1 + padRatio * 2),
    imgW,
    imgH,
  )

  const cx = (x1 + x2) / 2
  const cy = (y1 + y2) / 2
  // Kẹp vào biên ảnh: mặt ở sát mép thì dịch ô cắt vào trong thay vì để hở.
  const left = Math.min(Math.max(cx - side / 2, 0), imgW - side)
  const top = Math.min(Math.max(cy - side / 2, 0), imgH - side)

  const scale = zoomPx / side
  return {
    backgroundSize: `${imgW * scale}px ${imgH * scale}px`,
    backgroundPosition: `${-left * scale}px ${-top * scale}px`,
  }
}
