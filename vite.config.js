import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 8869,
    host: '0.0.0.0',
    proxy: {
      '/openApi': {
        target: 'http://127.0.0.1:9206',
        changeOrigin: true
      },
      '/ruleEngine': {
        target: 'http://127.0.0.1:9206',
        changeOrigin: true
      }
    }
  }
})
