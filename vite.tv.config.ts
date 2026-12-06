import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Android TV build: the desktop renderer plus the main-process services, bundled for the TV host's WebView
 * (tv/android). Node and Electron modules are swapped for small shims backed by the host (src/tv/shims).
 */
function tvHtml(): Plugin {
  const proxyScript = readFileSync(resolve('src/tv/proxy-fetch.js'), 'utf8')
  return {
    name: 'tubio-tv-html',
    transformIndexHtml: {
      // Before Vite reads the entry script out of the page.
      order: 'pre',
      handler: (html) =>
        html
          // The page and the proxy share one loopback origin: no CSP needed for upstream hosts.
          .replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '')
          // Lay out at 1280 CSS px whatever the TV's density: 1.5x the desktop scale, readable from the couch.
          .replace(
            /<meta name="viewport"[^>]*>/,
            '<meta name="viewport" content="width=1280, user-scalable=no" />'
          )
          .replace('src="/src/main.tsx"', 'src="../tv/main.ts"')
          .replace('<head>', `<head>\n    <script>${proxyScript}</script>`)
    }
  }
}

export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  envPrefix: 'VITE_',
  define: {
    'import.meta.env.VITE_TUBIO_TV': JSON.stringify('1'),
    'process.env': JSON.stringify({ TUBIO_DISABLE_AUTO_OPEN: '1' })
  },
  resolve: {
    alias: [
      { find: '@renderer', replacement: resolve('src/renderer/src') },
      { find: '@shared', replacement: resolve('src/shared') },
      { find: /^electron$/, replacement: resolve('src/tv/shims/electron.ts') },
      { find: /^better-sqlite3$/, replacement: resolve('src/tv/shims/betterSqlite.ts') },
      { find: /^(node:)?crypto$/, replacement: resolve('src/tv/shims/crypto.ts') },
      { find: /^(node:)?vm$/, replacement: resolve('src/tv/shims/vm.ts') }
    ]
  },
  plugins: [react(), tvHtml()],
  build: {
    outDir: resolve('tv/android/app/src/main/assets/www'),
    emptyOutDir: true,
    // Android TV WebViews lag behind desktop Chrome.
    target: ['chrome87'],
    sourcemap: false,
    chunkSizeWarningLimit: 4000
  }
})
