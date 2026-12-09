import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const additionalAllowedHosts = (process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      'pamela-pty-sending-self.trycloudflare.com',
      ...additionalAllowedHosts,
    ],
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
      '/login': { target: 'http://localhost:5000', changeOrigin: true },
      '/register': { target: 'http://localhost:5000', changeOrigin: true },
      '/auth': { target: 'http://localhost:5000', changeOrigin: true },
      '/ai': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
})
