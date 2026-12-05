import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import { extname, join } from 'path'
import { Readable } from 'stream'
import { app, BrowserWindow, protocol, session, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { IPC_CHANNELS } from '@shared/ipcChannels'
import type { DownloadJob, SignInState } from '@shared/types'
import { DownloadManager } from './downloads/downloadManager'
import { registerIpcHandlers } from './ipc/handlers'
import { TubioDatabase } from './storage/database'
import { createElectronTokenCipher } from './storage/tokenCipher'
import { InnertubeManager } from './youtube/innertubeManager'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tubio-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true
    }
  }
])

let mainWindow: BrowserWindow | null = null
let db: TubioDatabase | null = null

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'
  const isWin = process.platform === 'win32'

  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#050505',
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 18, y: 18 } } : {}),
    ...(isWin ? { backgroundMaterial: 'mica' as const } : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('ready-to-show', () => {
    if (process.env['TUBIO_HEADLESS_TEST'] !== '1') {
      win.show()
    }
  })

  win.on('maximize', () => {
    win.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, true)
  })

  win.on('unmaximize', () => {
    win.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, false)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

function getMimeForFile(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.mp4':
    case '.m4a':
      return 'video/mp4'
    case '.webm':
    case '.opus':
      return 'video/webm'
    case '.vtt':
      return 'text/vtt'
    default:
      return 'application/octet-stream'
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  void app.whenReady().then(() => {
    electronApp.setAppUserModelId('dev.tubio.desktop')

    session.defaultSession.webRequest.onHeadersReceived(
      { urls: ['https://*.googlevideo.com/*', 'https://*.youtube.com/*'] },
      (details, callback) => {
        const responseHeaders = { ...(details.responseHeaders ?? {}) }
        responseHeaders['Access-Control-Allow-Origin'] = ['*']
        responseHeaders['Access-Control-Allow-Headers'] = ['*']
        responseHeaders['Access-Control-Expose-Headers'] = ['*']
        responseHeaders['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS']
        callback({ responseHeaders })
      }
    )

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    const userDataDir = app.getPath('userData')
    const legacyDownloadsDir = join(app.getPath('downloads'), 'Tubio')
    // Downloads live inside the app by default (like a streaming app's offline library).
    const offlineLibraryDir = join(userDataDir, 'Offline Library')
    const database = new TubioDatabase(
      join(userDataDir, 'tubio.db'),
      createElectronTokenCipher(),
      legacyDownloadsDir
    )
    db = database

    protocol.handle('tubio-media', async (request) => {
      try {
        const url = new URL(request.url)
        const jobId = decodeURIComponent(url.hostname || url.pathname.replace(/^\/+/, ''))
        const entry = database.getDownloadRequest(jobId)
        if (!entry) return new Response('Not found', { status: 404 })

        const filePath = entry.job.outputPath
        const fileStat = await stat(filePath)
        const total = fileStat.size
        const mime = getMimeForFile(filePath)
        const rangeHeader = request.headers.get('range')

        if (rangeHeader) {
          const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader)
          if (match) {
            const start = Number.parseInt(match[1] ?? '0', 10)
            const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1
            if (start >= total || start > end) {
              return new Response(null, {
                status: 416,
                headers: { 'Content-Range': `bytes */${total}` }
              })
            }
            const stream = createReadStream(filePath, { start, end })
            return new Response(Readable.toWeb(stream) as unknown as BodyInit, {
              status: 206,
              headers: {
                'Content-Type': mime,
                'Content-Range': `bytes ${start}-${end}/${total}`,
                'Content-Length': String(end - start + 1),
                'Accept-Ranges': 'bytes'
              }
            })
          }
        }

        const stream = createReadStream(filePath)
        return new Response(Readable.toWeb(stream) as unknown as BodyInit, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Content-Length': String(total),
            'Accept-Ranges': 'bytes'
          }
        })
      } catch {
        return new Response('Media unavailable', { status: 404 })
      }
    })

    const innertube = new InnertubeManager({
      db: database,
      cacheDir: join(userDataDir, 'yt-cache'),
      onSignInState: (state: SignInState) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.AUTH_STATE_CHANGED, state)
        }
      }
    })

    const downloads = new DownloadManager({
      db: database,
      libraryDir: offlineLibraryDir,
      getClient: () => innertube.getPublicClient(),
      onJobsChanged: (jobs: DownloadJob[]) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC_CHANNELS.DOWNLOADS_CHANGED, jobs)
        }
      }
    })
    downloads.initializeAfterRestart()

    registerIpcHandlers({
      getWindow: () => mainWindow,
      db: database,
      innertube,
      downloads
    })

    mainWindow = createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow()
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('before-quit', () => {
    db?.close()
    db = null
  })
}
