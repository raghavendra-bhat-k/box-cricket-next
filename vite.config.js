import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/box-cricket-next/',
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js',
    // A couple of legacy jsdom component tests are timing-sensitive under full-suite
    // load; retry absorbs the occasional flake so CI stays reliable.
    retry: 2,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary'],
      include: ['src/**/*.{js,jsx}'],
      exclude: ['src/main.jsx', 'src/test/**'],
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Box Cricket Score Tracker',
        short_name: 'Box Cricket',
        description: 'Offline-first box cricket scoring app',
        theme_color: '#1a472a',
        background_color: '#f5f5f0',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/box-cricket-next/',
        icons: [
          {
            src: '/box-cricket-next/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/box-cricket-next/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
})
