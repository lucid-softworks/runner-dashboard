import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import stylex from '@stylexjs/unplugin'
import { viteSingleFile } from 'vite-plugin-singlefile'
// Wait for Vite to emit base CSS before merging StyleX, then inline both.
const sheets = stylex.vite()
sheets.generateBundle = { order: 'post', handler: sheets.generateBundle }
export default defineConfig({
  plugins: [sheets, react(), viteSingleFile()],
  server: { proxy: { '/status': 'http://127.0.0.1:18741' } },
})
