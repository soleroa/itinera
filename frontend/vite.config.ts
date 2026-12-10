import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // The browser tests in e2e/ belong to Playwright.
    exclude: ['e2e/**', 'node_modules/**'],
  },
  server: {
    proxy: {
      '/agent': process.env.API_URL ?? 'http://localhost:3001',
      '/trips': process.env.API_URL ?? 'http://localhost:3001',
    },
  },
})
