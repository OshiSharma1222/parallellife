import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/health': 'http://localhost:3001',
      '/grid': 'http://localhost:3001',
      '/events': 'http://localhost:3001',
      '/toggle': 'http://localhost:3001',
      '/step': 'http://localhost:3001',
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true
      }
    }
  }
})
