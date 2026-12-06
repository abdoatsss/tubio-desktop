/**
 * Tubio TV's implementation of `window.tubio`.
 *
 * On desktop these calls cross Electron IPC to the main process (src/main/ipc/handlers.ts). On Android TV the same
 * service code runs in the page itself: storage and token encryption go through the host's native bridge, and
 * YouTube traffic goes through the loopback proxy (proxy-fetch.js). Downloads are not offered on TV.
 */
import { Platform } from 'youtubei.js'
import type {
  DownloadInspection,
  DownloadJob,
  PlatformInfo,
  SignInState,
  TubioBridge
} from '@shared/types'
import { TubioDatabase } from '../main/storage/database'
import type { TokenCipher } from '../main/storage/tokenCipher'
import { InnertubeManager } from '../main/youtube/innertubeManager'
import { executeWaaRpcPost } from '../main/youtube/playerLoader'
import { callNative, nativeApi } from './native'

// Behave like the desktop's Node runtime: send the client's own User-Agent and Origin (the proxy restores them).
;(Platform.shim as { server: boolean }).server = true

function createTvTokenCipher(): TokenCipher {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  return {
    isAvailable: () => nativeApi().cipherAvailable(),
    encrypt: (plaintext: string) => {
      const sealed = callNative<string>(nativeApi().encrypt(plaintext))
      return encoder.encode(sealed) as unknown as Buffer
    },
    decrypt: (ciphertext: Buffer) => {
      const sealed = decoder.decode(ciphertext as unknown as Uint8Array)
      return callNative<string>(nativeApi().decrypt(sealed))
    }
  }
}

type Listener<T> = (value: T) => void

function createEmitter<T>(): { emit: (value: T) => void; on: (l: Listener<T>) => () => void } {
  const listeners = new Set<Listener<T>>()
  return {
    emit: (value) => listeners.forEach((l) => l(value)),
    on: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    }
  }
}

const downloadsUnavailable = (): Promise<never> =>
  Promise.reject(new Error('Downloads are not available on Tubio for TV.'))

export function installTvBridge(): void {
  const db = new TubioDatabase('tubio.db', createTvTokenCipher())
  const authEvents = createEmitter<SignInState>()
  const innertube = new InnertubeManager({
    db,
    cacheDir: 'yt-cache',
    onSignInState: (state) => authEvents.emit(state)
  })

  // Async like IPC, so callers keep the same timing and error behaviour as on desktop.
  const run = <T>(fn: () => T | Promise<T>): Promise<T> => {
    try {
      return Promise.resolve(fn())
    } catch (err) {
      return Promise.reject(err)
    }
  }

  const bridge: TubioBridge = {
    getPlatformInfo: () => Promise.resolve<PlatformInfo>({ platform: 'tv', isMaximized: true }),
    windowMinimize: () => Promise.resolve(),
    windowToggleMaximize: () => Promise.resolve(true),
    windowClose: () => run(() => nativeApi().exitApp()),
    isOnline: () => Promise.resolve(navigator.onLine),
    listProfiles: () => run(() => db.listProfiles()),
    getActiveProfileId: () => run(() => db.getAppState('active_profile_id')),
    selectProfile: (profileId) => run(() => db.touchProfile(profileId)),
    removeProfile: (profileId) =>
      run(async () => {
        await innertube.removeProfile(profileId)
        return db.listProfiles()
      }),
    startSignIn: () => run(() => innertube.startSignIn()),
    cancelSignIn: () => run(() => innertube.cancelSignIn()),
    getSignInState: () => run(() => innertube.getSignInState()),
    copyText: () => Promise.resolve(),
    openExternalUrl: () => Promise.resolve(),
    showItemInFolder: () => Promise.resolve(),
    pickFolder: () => Promise.resolve(null),
    getSettings: () => run(() => db.getSettings()),
    updateSettings: (patch) => run(() => db.updateSettings(patch)),
    getHomeFeed: (profileId) => run(() => innertube.getHomeFeed(profileId)),
    getSubscriptionsFeed: (profileId) => run(() => innertube.getSubscriptionsFeed(profileId)),
    getHistoryFeed: (profileId) => run(() => innertube.getHistoryFeed(profileId)),
    getPlaylists: (profileId) => run(() => innertube.getPlaylists(profileId)),
    getPlaylistDetail: (profileId, playlistId) =>
      run(() => innertube.getPlaylistDetail(profileId, playlistId)),
    createPlaylist: (profileId, req) => run(() => innertube.createPlaylist(profileId, req)),
    addVideoToPlaylist: (profileId, playlistId, videoId) =>
      run(() => innertube.addVideoToPlaylist(profileId, playlistId, videoId)),
    removeVideoFromPlaylist: (profileId, playlistId, videoId) =>
      run(() => innertube.removeVideoFromPlaylist(profileId, playlistId, videoId)),
    getChannelPage: (profileId, channelId) => run(() => innertube.getChannelPage(profileId, channelId)),
    getChannelTab: (profileId, req) => run(() => innertube.getChannelTab(profileId, req)),
    toggleSubscribe: (profileId, channelId, subscribe) =>
      run(() => innertube.toggleSubscribe(profileId, channelId, subscribe)),
    getTopicFeed: (profileId, topic) => run(() => innertube.getTopicFeed(profileId, topic)),
    searchYouTube: (profileId, query) => run(() => innertube.searchYouTube(profileId, query)),
    getSearchSuggestions: (profileId, query) => run(() => innertube.getSearchSuggestions(profileId, query)),
    getMusicHome: (profileId) => run(() => innertube.getMusicHome(profileId)),
    getMusicExplore: () => run(() => innertube.getMusicExplore()),
    getMusicMoodCategory: (profileId, req) => run(() => innertube.getMusicMoodCategory(profileId, req)),
    searchMusic: (profileId, query) => run(() => innertube.searchMusic(profileId, query)),
    searchMusicDetailed: (profileId, query) => run(() => innertube.searchMusicDetailed(profileId, query)),
    getMusicPlaylist: (profileId, playlistId) => run(() => innertube.getMusicPlaylist(profileId, playlistId)),
    getMusicAlbum: (profileId, albumId) => run(() => innertube.getMusicAlbum(profileId, albumId)),
    getMusicArtist: (profileId, artistId) => run(() => innertube.getMusicArtist(profileId, artistId)),
    getMusicRadio: (profileId, videoId) => run(() => innertube.getMusicRadio(profileId, videoId)),
    getMusicLibrary: (profileId) => run(() => innertube.getMusicLibrary(profileId)),
    rateMusicTrack: (profileId, videoId, rating) =>
      run(() => innertube.rateMusicTrack(profileId, videoId, rating)),
    recordMusicPlay: (profileId, track, listenedSeconds) =>
      run(() => db.recordMusicPlay(profileId, track, listenedSeconds)),
    getMusicStats: (profileId) => run(() => db.getMusicStats(profileId)),
    loadMusicTrack: (profileId, track) => run(() => innertube.loadMusicTrack(profileId, track)),
    resolveMusicVideo: (profileId, title, artist, currentId) =>
      run(() => innertube.resolveMusicVideo(profileId, title, artist, currentId)),
    prefetchVideo: (profileId, videoId) => run(() => innertube.prefetchVideo(profileId, videoId)),
    loadPlayerVideo: (profileId, videoId) => run(() => innertube.loadPlayerVideo(profileId, videoId)),
    reloadPlayerVideo: (profileId, videoId, reloadPlaybackContext) =>
      run(() => innertube.reloadPlayerVideo(profileId, videoId, reloadPlaybackContext)),
    waaRpcPost: (endpoint, bodyJson) => run(() => executeWaaRpcPost(endpoint, bodyJson)),
    saveWatchProgress: (entry) => run(() => db.saveWatchProgress(entry)),
    getContinueWatching: (profileId) => run(() => db.listContinueWatching(profileId)),
    inspectDownload: (): Promise<DownloadInspection> => downloadsUnavailable(),
    startDownload: (): Promise<DownloadJob> => downloadsUnavailable(),
    listDownloads: () => Promise.resolve([]),
    pauseDownload: () => Promise.resolve(),
    resumeDownload: () => Promise.resolve(),
    retryDownload: () => Promise.resolve(),
    cancelDownload: () => Promise.resolve(),
    deleteDownload: () => Promise.resolve(),
    onSignInStateChanged: (listener) => authEvents.on(listener),
    onDownloadsChanged: () => () => {},
    onWindowMaximizedChanged: () => () => {}
  }

  ;(window as unknown as { tubio: TubioBridge }).tubio = bridge
}
