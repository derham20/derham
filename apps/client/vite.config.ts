import { defineConfig } from 'vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { fileURLToPath, URL } from 'node:url'

// Sharing through a tunnel (`make share`): the app is built with VITE_API_BASE_URL=/api and reaches the API through
// this proxy, so the browser sees a single origin (the login cookie stays first-party, no CORS). Unused otherwise.
const apiProxy = {
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
    ws: true, // live notifications (/api/notifications/ws)
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
}
// Tunnel hostnames the dev and preview servers may answer to (Vite refuses unknown hosts).
const tunnelHosts = ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.dev', '.ngrok.io']

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    viteReact(),
    tailwindcss(),
  ],
  // Node may resolve "localhost" to ::1 only, leaving the browser's IPv4
  // HMR WebSocket with nothing to connect to (docker's --host overrides this).
  server: {
    host: '127.0.0.1',
    proxy: apiProxy,
    allowedHosts: tunnelHosts,
  },
  preview: {
    host: '127.0.0.1',
    proxy: apiProxy,
    allowedHosts: tunnelHosts,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
