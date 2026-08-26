import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Nhận cả test đặt cạnh mã nguồn. Nếu chỉ liệt kê tests/ thì test viết
    // trong src/ bị bỏ qua âm thầm mà bộ test vẫn báo xanh — im lặng kiểu đó
    // nguy hiểm hơn hẳn một test đỏ.
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
})
