import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /api/<module>[/<action>][?query] → the standalone endpoint file. The
// endpoint files themselves are the source of truth — an unknown module just
// 404s from the plugin — so this rewrite stays generic instead of maintaining
// a hardcoded module list that silently rots as endpoints are added. Both
// `/api/orders` and `/api/orders.php?...` forms are accepted.
function proxyRewrite(path) {
  const [pathname, query] = path.split('?')
  const match = pathname.match(/^\/api\/([a-z][a-z0-9_-]*)(?:\.php)?(\/.*)?$/)
  if (!match) return path
  const module = match[1]
  const target = `/wp-content/plugins/app-core/api/${module}.php`
  const rest = (match[2] || '').replace(/^\/+|\/+$/g, '')
  const queryParams = []
  if (rest) {
    const parts = rest.split('/')
    if (parts.length === 1) {
      if (/^\d+$/.test(parts[0])) {
        queryParams.push(`id=${parts[0]}`)
      } else {
        queryParams.push(`action=${parts[0]}`, `${parts[0]}=1`)
      }
    } else if (parts.length === 2) {
      if (/^\d+$/.test(parts[0])) {
        queryParams.push(`id=${parts[0]}`, `action=${parts[1]}`, `${parts[1]}=1`)
      } else {
        queryParams.push(`${parts[0]}=1`, `action=${parts[0]}`, `id=${parts[1]}`)
      }
    }
  }
  const qs = [...queryParams, ...(query ? [query] : [])].join('&')
  return `${target}${qs ? `?${qs}` : ''}`
}

// Dev: Vite serves the SPA at "/" and proxies /api to the WP container.
// Prod: `npm run build` emits dist/ that app-core streams at /app — the SPA
// lives under /app, so built asset URLs and the router basename must too.
// VITE_BASE overrides for static hosts that serve dist/ at the domain root.
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/' : (process.env.VITE_BASE || '/app/'),
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    // Docker Desktop bind mounts on Windows don't propagate inotify events;
    // polling keeps HMR and fresh transforms working.
    watch: { usePolling: true, interval: 300 },
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:8081',
        changeOrigin: true,
        rewrite: proxyRewrite,
      },
      '/wp-content/uploads': {
        target: process.env.VITE_API_TARGET || 'http://localhost:8081',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        entryFileNames: 'assets/index.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
  },
}))
