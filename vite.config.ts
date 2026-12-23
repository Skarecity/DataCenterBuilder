import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@catalog': at('./catalog'), '@': at('./src') } },
  build: { chunkSizeWarningLimit: 1600 },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'] },
})
