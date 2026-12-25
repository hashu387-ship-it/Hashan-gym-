/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'work-days.ics', 'ramadan.ics'],
      manifest: {
        name: 'Hashan Fit',
        short_name: 'Hashan Fit',
        description: 'From 96 to 80 kg: meals, workouts with a 3D coach, sleep and Fitbit, minute by minute.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#17112c',
        theme_color: '#17112c',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
        globIgnores: ['3d/**', '**/*-{italic,vietnamese,extra}*'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/3d\//, /\.ics$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/3d/'),
            handler: 'CacheFirst',
            options: { cacheName: '3d-exercises', expiration: { maxEntries: 600 } },
          },
        ],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 700 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
  },
});
