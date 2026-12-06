#!/usr/bin/env node
/**
 * Runs the Android TV build in a desktop browser, for development without a TV or emulator.
 *
 * Stands in for the Android host: serves the built bundle (npm run build:tv), forwards /__p/ like LocalServer.kt,
 * and answers the native bridge (window.TubioNative, NativeBridge.kt) over synchronous XHR, backed by node:sqlite.
 * Tokens are encrypted with a throwaway in-memory key, so sign-ins don't survive a restart of this server.
 *
 *   npm run build:tv && node scripts/tv-dev-server.mjs [port]
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname, resolve } from 'node:path'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'

const PORT = Number(process.argv[2] ?? 47700)
const ROOT = resolve('tv/android/app/src/main/assets/www')
const SECRET = randomBytes(24).toString('hex')
const KEY = randomBytes(32)
const DB_PATH = join(tmpdir(), 'tubio-tv-dev.db')

const ALLOWED = [
  '.youtube.com', '.googlevideo.com', '.googleapis.com', '.google.com', '.ytimg.com', '.ggpht.com',
  '.googleusercontent.com', '.youtube-nocookie.com', '.lrclib.net', '.sponsor.ajay.app'
]
const DROP_REQ = new Set([
  'host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding', 'keep-alive', 'upgrade',
  'x-tubio-key', 'x-tubio-headers'
])
const DROP_RES = new Set([
  'connection', 'content-length', 'transfer-encoding', 'content-encoding', 'keep-alive', 'set-cookie', 'alt-svc',
  'strict-transport-security', 'content-security-policy', 'cache-control', 'cross-origin-resource-policy',
  'cross-origin-opener-policy', 'report-to', 'nel'
])
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2'
}

const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')

// The browser stand-in for NativeBridge.kt: same method names and JSON conventions, over synchronous XHR.
const NATIVE_SHIM = `<script>
(function () {
  function call(method, args) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/__native/' + method, false);
    xhr.setRequestHeader('x-tubio-key', '${SECRET}');
    xhr.send(JSON.stringify(args));
    return xhr.responseText;
  }
  window.TubioNative = {
    sqlExec: function (sql) { return call('sqlExec', [sql]); },
    sqlRun: function (sql, p) { return call('sqlRun', [sql, p]); },
    sqlAll: function (sql, p) { return call('sqlAll', [sql, p]); },
    cipherAvailable: function () { return true; },
    encrypt: function (t) { return call('encrypt', [t]); },
    decrypt: function (t) { return call('decrypt', [t]); },
    sha256Hex: function (t) { return JSON.parse(call('sha256Hex', [t])); },
    exitApp: function () { console.log('[tv-dev] exitApp'); },
    appVersion: function () { return 'dev'; }
  };
  window.addEventListener('keydown', function (e) {
    // Backspace stands in for the remote's Back button (outside text fields).
    var t = e.target;
    if (e.key === 'Backspace' && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) {
      e.preventDefault();
      var handled = window.__tubioBack && window.__tubioBack();
      if (!handled) console.log('[tv-dev] Back at root: the app would go to the background');
    }
  }, true);
})();
</script>`

function decodeParams(json) {
  return JSON.parse(json).map((v) => (v && typeof v === 'object' && '$b64' in v ? Buffer.from(v.$b64, 'base64') : v))
}

function encodeRow(row) {
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : typeof v === 'bigint' ? Number(v) : v
  }
  return out
}

const nativeMethods = {
  sqlExec: (sql) => (db.exec(sql), null),
  sqlRun: (sql, params) => {
    const r = db.prepare(sql).run(...decodeParams(params))
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }
  },
  sqlAll: (sql, params) => db.prepare(sql).all(...decodeParams(params)).map(encodeRow),
  encrypt: (text) => {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', KEY, iv)
    const body = Buffer.concat([c.update(text, 'utf8'), c.final(), c.getAuthTag()])
    return Buffer.concat([iv, body]).toString('base64')
  },
  decrypt: (b64) => {
    const sealed = Buffer.from(b64, 'base64')
    const d = createDecipheriv('aes-256-gcm', KEY, sealed.subarray(0, 12))
    d.setAuthTag(sealed.subarray(sealed.length - 16))
    return Buffer.concat([d.update(sealed.subarray(12, sealed.length - 16)), d.final()]).toString('utf8')
  },
  sha256Hex: (text) => createHash('sha256').update(text).digest('hex')
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

async function handleNative(req, res, method) {
  let payload
  try {
    const args = JSON.parse((await readBody(req)).toString('utf8'))
    payload = JSON.stringify(nativeMethods[method](...args))
  } catch (e) {
    payload = JSON.stringify({ __error: e instanceof Error ? e.message : String(e) })
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(payload ?? 'null')
}

async function handleProxy(req, res) {
  const rest = req.url.slice('/__p/'.length)
  const slash = rest.indexOf('/')
  const host = (slash >= 0 ? rest.slice(0, slash) : rest).toLowerCase()
  if (!ALLOWED.some((s) => host === s.slice(1) || host.endsWith(s))) {
    res.writeHead(403).end('host not allowed')
    return
  }
  const headers = {}
  const tunnel = req.headers['x-tubio-headers']
  if (tunnel) {
    for (const [k, v] of Object.entries(JSON.parse(decodeURIComponent(tunnel)))) {
      if (!DROP_REQ.has(k.toLowerCase())) headers[k] = v
    }
  }
  if (req.headers['content-type'] && !headers['content-type']) headers['content-type'] = req.headers['content-type']
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req)
  let upstream
  try {
    upstream = await fetch(`https://${host}${slash >= 0 ? rest.slice(slash) : '/'}`, {
      method: req.method,
      headers,
      body,
      redirect: 'follow'
    })
  } catch (e) {
    res.writeHead(502).end(String(e))
    return
  }
  const out = { 'cache-control': 'no-store', 'x-tubio-final-url': upstream.url }
  upstream.headers.forEach((v, k) => {
    if (!DROP_RES.has(k.toLowerCase())) out[k] = v
  })
  res.writeHead(upstream.status, out)
  if (!upstream.body || req.method === 'HEAD') {
    res.end()
    return
  }
  Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res)
}

async function handleAsset(req, res) {
  let path = decodeURIComponent(req.url.split('?')[0])
  if (path === '/' || path === '') path = '/index.html'
  if (path.includes('..')) return res.writeHead(400).end()
  try {
    let data = await readFile(join(ROOT, path))
    if (path === '/index.html') {
      data = Buffer.from(
        data.toString('utf8').replace('__TUBIO_PROXY_KEY__', SECRET).replace('<head>', `<head>\n${NATIVE_SHIM}`)
      )
    }
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    res.end(data)
  } catch {
    res.writeHead(404).end('not found')
  }
}

createServer((req, res) => {
  const url = req.url ?? '/'
  if (url.startsWith('/__p/') || url.startsWith('/__native/')) {
    if (req.headers['x-tubio-key'] !== SECRET) return res.writeHead(403).end('forbidden')
    if (url.startsWith('/__native/')) return void handleNative(req, res, url.slice('/__native/'.length))
    return void handleProxy(req, res)
  }
  return void handleAsset(req, res)
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Tubio TV dev server: http://127.0.0.1:${PORT}  (database: ${DB_PATH})`)
})
