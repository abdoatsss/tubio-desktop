import { clipboard, dialog, ipcMain, net, shell, type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '@shared/ipcChannels'
import type {
  AppSettings,
  ChannelSortKind,
  ChannelTabKind,
  MusicItem,
  PlatformInfo,
  StartDownloadRequest
} from '@shared/types'
import type { DownloadManager } from '../downloads/downloadManager'
import type { TubioDatabase } from '../storage/database'
import type { InnertubeManager } from '../youtube/innertubeManager'
import { executeWaaRpcPost } from '../youtube/playerLoader'

export function registerIpcHandlers(options: {
  getWindow: () => BrowserWindow | null
  db: TubioDatabase
  innertube: InnertubeManager
  downloads: DownloadManager
}): void {
  const { getWindow, db, innertube, downloads } = options

  ipcMain.handle(IPC_CHANNELS.PLATFORM_INFO, (): PlatformInfo => {
    const win = getWindow()
    const platform =
      process.platform === 'darwin' || process.platform === 'win32'
        ? process.platform
        : 'linux'
    return { platform, isMaximized: win?.isMaximized() ?? false }
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => getWindow()?.minimize())
  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, (): boolean => {
    const win = getWindow()
    if (!win) return false
    if (win.isMaximized()) {
      win.unmaximize()
      return false
    }
    win.maximize()
    return true
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => getWindow()?.close())
  ipcMain.handle(IPC_CHANNELS.SYSTEM_IS_ONLINE, () => net.isOnline())
  ipcMain.handle(IPC_CHANNELS.SYSTEM_COPY_TEXT, (_e, text: string) => clipboard.writeText(text))

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, async (_e, rawUrl: string) => {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') throw new Error('Only HTTPS external URLs are permitted.')
    await shell.openExternal(parsed.toString())
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SHOW_IN_FOLDER, (_e, filePath: string) => {
    shell.showItemInFolder(filePath)
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_PICK_FOLDER, async () => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle(IPC_CHANNELS.PROFILES_LIST, () => db.listProfiles())
  ipcMain.handle(IPC_CHANNELS.PROFILES_GET_ACTIVE, () => db.getAppState('active_profile_id'))
  ipcMain.handle(IPC_CHANNELS.PROFILES_SELECT, (_e, profileId: string) => db.touchProfile(profileId))
  ipcMain.handle(IPC_CHANNELS.PROFILES_REMOVE, async (_e, profileId: string) => {
    await innertube.removeProfile(profileId)
    return db.listProfiles()
  })

  ipcMain.handle(IPC_CHANNELS.AUTH_START_SIGN_IN, () => innertube.startSignIn())
  ipcMain.handle(IPC_CHANNELS.AUTH_CANCEL_SIGN_IN, () => innertube.cancelSignIn())
  ipcMain.handle(IPC_CHANNELS.AUTH_GET_STATE, () => innertube.getSignInState())

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => db.getSettings())
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_e, patch: Partial<AppSettings>) =>
    db.updateSettings(patch)
  )

  ipcMain.handle(IPC_CHANNELS.FEED_GET_HOME, (_e, profileId: string) =>
    innertube.getHomeFeed(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.FEED_GET_SUBSCRIPTIONS, (_e, profileId: string) =>
    innertube.getSubscriptionsFeed(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.FEED_GET_HISTORY, (_e, profileId: string) =>
    innertube.getHistoryFeed(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.FEED_GET_PLAYLISTS, (_e, profileId: string) =>
    innertube.getPlaylists(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.FEED_GET_PLAYLIST_DETAIL, (_e, profileId: string, playlistId: string) =>
    innertube.getPlaylistDetail(profileId, playlistId)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_CREATE_PLAYLIST,
    (
      _e,
      profileId: string,
      req: { title: string; videoIds?: string[]; privacy?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC' }
    ) => innertube.createPlaylist(profileId, req)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_ADD_TO_PLAYLIST,
    (_e, profileId: string, playlistId: string, videoId: string) =>
      innertube.addVideoToPlaylist(profileId, playlistId, videoId)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_REMOVE_FROM_PLAYLIST,
    (_e, profileId: string, playlistId: string, videoId: string) =>
      innertube.removeVideoFromPlaylist(profileId, playlistId, videoId)
  )
  ipcMain.handle(IPC_CHANNELS.FEED_GET_CHANNEL, (_e, profileId: string, channelId: string) =>
    innertube.getChannelPage(profileId, channelId)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_GET_CHANNEL_TAB,
    (
      _e,
      profileId: string,
      req: {
        channelId: string
        tab: ChannelTabKind
        sort?: ChannelSortKind
        continuationToken?: string | null
      }
    ) => innertube.getChannelTab(profileId, req)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_TOGGLE_SUBSCRIBE,
    (_e, profileId: string, channelId: string, subscribe: boolean) =>
      innertube.toggleSubscribe(profileId, channelId, subscribe)
  )
  ipcMain.handle(
    IPC_CHANNELS.FEED_GET_TOPIC,
    (_e, profileId: string, topic: 'live' | 'gaming' | 'news' | 'sports') =>
      innertube.getTopicFeed(profileId, topic)
  )
  ipcMain.handle(IPC_CHANNELS.SEARCH_QUERY, (_e, profileId: string, query: string) =>
    innertube.searchYouTube(profileId, query)
  )
  ipcMain.handle(IPC_CHANNELS.SEARCH_SUGGESTIONS, (_e, profileId: string, query: string) =>
    innertube.getSearchSuggestions(profileId, query)
  )

  ipcMain.handle(IPC_CHANNELS.MUSIC_HOME, (_e, profileId?: string) =>
    innertube.getMusicHome(typeof profileId === 'string' ? profileId : undefined)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_EXPLORE, () => innertube.getMusicExplore())
  ipcMain.handle(
    IPC_CHANNELS.MUSIC_MOOD_CATEGORY,
    (_e, profileId: string, req: { browseId: string; params: string; title: string }) =>
      innertube.getMusicMoodCategory(profileId, req)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_SEARCH, (_e, profileId: string, query: string) =>
    innertube.searchMusic(profileId, query)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_SEARCH_DETAILED, (_e, profileId: string, query: string) =>
    innertube.searchMusicDetailed(profileId, query)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_PLAYLIST, (_e, profileId: string, playlistId: string) =>
    innertube.getMusicPlaylist(profileId, playlistId)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_ALBUM, (_e, profileId: string, albumId: string) =>
    innertube.getMusicAlbum(profileId, albumId)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_ARTIST, (_e, profileId: string, artistId: string) =>
    innertube.getMusicArtist(profileId, artistId)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_RADIO, (_e, profileId: string, videoId: string) =>
    innertube.getMusicRadio(profileId, videoId)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_LIBRARY, (_e, profileId: string) =>
    innertube.getMusicLibrary(profileId)
  )
  ipcMain.handle(
    IPC_CHANNELS.MUSIC_RATE,
    (_e, profileId: string, videoId: string, rating: 'like' | 'dislike' | 'none') =>
      innertube.rateMusicTrack(profileId, videoId, rating)
  )
  ipcMain.handle(
    IPC_CHANNELS.MUSIC_RECORD_PLAY,
    (_e, profileId: string, track: MusicItem, listenedSeconds: number) =>
      db.recordMusicPlay(profileId, track, listenedSeconds)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_STATS, (_e, profileId: string) =>
    db.getMusicStats(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.MUSIC_LOAD_TRACK, (_e, profileId: string, track: MusicItem) =>
    innertube.loadMusicTrack(profileId, track)
  )
  ipcMain.handle(
    IPC_CHANNELS.MUSIC_RESOLVE_VIDEO,
    (_e, profileId: string, title: string, artist: string, currentId: string) =>
      innertube.resolveMusicVideo(profileId, title, artist, currentId)
  )

  ipcMain.handle(IPC_CHANNELS.PLAYER_PREFETCH, (_e, profileId: string, videoId: string) =>
    innertube.prefetchVideo(profileId, videoId)
  )
  ipcMain.handle(IPC_CHANNELS.PLAYER_LOAD_VIDEO, (_e, profileId: string, videoId: string) =>
    innertube.loadPlayerVideo(profileId, videoId)
  )
  ipcMain.handle(
    IPC_CHANNELS.PLAYER_RELOAD_VIDEO,
    (_e, profileId: string, videoId: string, reloadContext: unknown) =>
      innertube.reloadPlayerVideo(profileId, videoId, reloadContext)
  )
  ipcMain.handle(
    IPC_CHANNELS.PLAYER_WAA_POST,
    (_e, endpoint: 'Create' | 'GenerateIT', bodyJson: string) =>
      executeWaaRpcPost(endpoint, bodyJson)
  )

  ipcMain.handle(
    IPC_CHANNELS.WATCH_SAVE_PROGRESS,
    (
      _e,
      entry: {
        profileId: string
        videoId: string
        title: string
        channelName: string
        thumbnailUrl: string
        positionSeconds: number
        durationSeconds: number
      }
    ) => db.saveWatchProgress(entry)
  )
  ipcMain.handle(IPC_CHANNELS.WATCH_CONTINUE_LIST, (_e, profileId: string) =>
    db.listContinueWatching(profileId)
  )

  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_INSPECT, (_e, profileId: string, videoId: string) =>
    downloads.inspectVideo(profileId, videoId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_START, (_e, req: StartDownloadRequest) =>
    downloads.startDownload(req)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_LIST, (_e, profileId: string) =>
    downloads.listJobs(profileId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_PAUSE, (_e, jobId: string) =>
    downloads.pauseDownload(jobId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_RESUME, (_e, jobId: string) =>
    downloads.resumeDownload(jobId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_RETRY, (_e, jobId: string) =>
    downloads.retryDownload(jobId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_CANCEL, (_e, jobId: string) =>
    downloads.cancelDownload(jobId)
  )
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_DELETE, (_e, jobId: string) =>
    downloads.deleteDownload(jobId)
  )
}
