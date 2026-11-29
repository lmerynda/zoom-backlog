import { defineConfig } from 'vitest/config'

// The server (server/main.ts) listens on 5190 and serves dist/ in production; in development this
// server proxies /api to it, the SSE stream included.
export default defineConfig({
  cacheDir: '.cache/vite',
  server: {
    port: 5191,
    strictPort: true,
    proxy: { '/api': { target: process.env.BACKLOG_API ?? 'http://127.0.0.1:5190', changeOrigin: false } },
  },
  worker: { format: 'es' },
  build: { outDir: 'dist', target: 'es2022' },
  // Stream worktrees under .claude/ hold copies of test/; without this each suite runs once per copy.
  test: { include: ['test/**/*.test.ts'] },
})
