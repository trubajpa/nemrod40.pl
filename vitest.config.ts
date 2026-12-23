import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts', './src/test/offlineFirebase.ts'],
    exclude: ['functions/**', 'tests/firestore-rules/**', '**/node_modules/**', '**/*.local/**', '_import-local/**'],
    maxWorkers: 4,
    clearMocks: true,
  },
})
