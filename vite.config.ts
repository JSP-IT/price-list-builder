/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Leaves the Content-Security-Policy of index.html out while developing: Vite's development server adds inline scripts
 * and styles that the policy refuses. The build keeps it.
 */
function noPolicyInDevelopment(): Plugin {
  return {
    name: 'no-policy-in-development',
    apply: 'serve',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, '') },
  };
}

export default defineConfig({
  // Relative asset paths, so the built site works from any folder or subpath of a static web server.
  base: './',
  plugins: [react(), noPolicyInDevelopment()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Inline nothing as data: URLs, so the Content-Security-Policy can stay strict.
    assetsInlineLimit: 0,
    // pdf-lib makes up most of the bundle. The whole application is one static download that is then cached.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
    // Some UI tests type a lot and take seconds on a busy machine.
    testTimeout: 15_000,
  },
});
