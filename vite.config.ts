import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  css: {
    modules: { localsConvention: 'camelCaseOnly' },
  },
  build: {
    // pdfjs and sheetjs are large and loaded on demand; keep them out of the
    // entry chunk so the app shell stays small.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('pdfjs-dist')) return 'pdf'
          if (id.includes('xlsx')) return 'xlsx'
        },
      },
    },
  },
})
