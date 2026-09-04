import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 8869,
    host: '0.0.0.0',
    proxy: {
      '/pro-api': {
        target: 'http://127.0.0.1:9206',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/pro-api/, '')
      },
      '/openApi': {
        target: 'http://127.0.0.1:9206',
        changeOrigin: true,
        ws: true
      }
    }
  }
})
