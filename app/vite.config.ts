import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// COOP/COEP 標頭確保 PassportSim WASM 所需的 SharedArrayBuffer 可正常運作
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  server: {
    headers: isolationHeaders,
  },
  preview: {
    headers: isolationHeaders,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['bins/*.bin'],
      manifest: {
        name: 'AI Passport 工坊 (BYOK 本機工作站)',
        short_name: 'AI Passport 工坊',
        description: '手機端 BYOK AI 開發、PassportSim 模擬與 ESP32-C3 刷機工具',
        theme_color: '#0b0f19',
        background_color: '#0b0f19',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'zh-Hant-TW',
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,bin,wasm,mjs,zip,json}'],
      },
    }),
  ],
});
