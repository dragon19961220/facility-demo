import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// base 用相對路徑，放在 GitHub Pages 的任何 repo 名稱底下都能開
export default defineConfig({ base: './', plugins: [react()], build: { chunkSizeWarningLimit: 1600 } })
