import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { execSync } from 'node:child_process'

// เวอร์ชันใต้โลโก้ (คุณตั้ม 12 ธ.ค. 69): v1.<จำนวน commit> · รหัส commit · เวลา build
const git = (c: string) => { try { return execSync(`git ${c}`).toString().trim() } catch { return '' } }
const APP_VERSION = `v1.${git('rev-list --count HEAD') || '0'}`
const APP_COMMIT = git('rev-parse --short HEAD')
const APP_BUILT = new Date().toISOString()

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
    __APP_BUILT__: JSON.stringify(APP_BUILT),
  },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
})
