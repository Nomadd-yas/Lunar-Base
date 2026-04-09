import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  // Загружаем .env / .env.production в зависимости от режима
  const env = loadEnv(mode, process.cwd(), '')

  const backendUrl = env.VITE_BACKEND_URL || 'http://localhost:8002'
  // ws:// / wss:// автоматически из http:// / https://
  const wsUrl = backendUrl.replace(/^http/, 'ws')

  return {
    plugins: [vue()],
    server: {
      port: 3001,
      allowedHosts: ['desolately-apposite-bream.cloudpub.ru'],
      hmr: { host: 'localhost', port: 3001 },
      proxy: {
        // /api и /ws проксируются на бэкенд, адрес берётся из .env
        '/api': { target: backendUrl, changeOrigin: true },
        '/ws':  { target: wsUrl,      ws: true },
      },
    },
  }
})
