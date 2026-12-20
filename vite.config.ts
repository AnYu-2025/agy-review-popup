import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Antigravity loads Sidecar UIs over custom `plugin://` protocol where
// `type="module"` and `crossorigin` tags can be blocked by Chromium CORS checks.
// Emit a classic deferred IIFE bundle + plain stylesheet without `crossorigin`.
function classicPluginSchemeHtml() {
  return {
    name: 'classic-plugin-scheme-html',
    enforce: 'post' as const,
    transformIndexHtml(html: string) {
      return html
        .replace(/\s+crossorigin(?:="[^"]*")?/g, '')
        .replace(/<script\s+type="module"\s+/g, '<script defer ');
    },
  };
}

export default defineConfig({
  plugins: [react(), classicPluginSchemeHtml()],
  base: './',
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/ui/**/*.test.{ts,tsx}'],
    setupFiles: ['test/ui/setup.ts'],
  },
});
