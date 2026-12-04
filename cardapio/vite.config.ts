import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __MENU_MEDIA__: 'undefined' },
  optimizeDeps: {
    include: [
      '@radix-ui/react-dialog',
      'clsx',
      'tailwind-merge',
      'react-hook-form',
      '@hookform/resolvers/zod',
    ],
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/tests/**/*.test.{ts,tsx}'], environment: 'jsdom' },
})
