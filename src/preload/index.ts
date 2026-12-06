import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '@shared/ipcChannels'
import type {
  AppSettings,
  ChannelPageData,
  ChannelSortKind,
  ChannelTabKind,
  ChannelTabPage,
  DownloadInspection,
  DownloadJob,
  HomeFeedResult,
  HomeFeedSection,
  MusicAlbumResult,
  MusicArtistPageData,
  MusicExploreResult,
  MusicHomeResult,
  MusicItem,
  MusicLibraryData,
  MusicListeningStats,
  MusicPlaylistResult,
  MusicSearchResult,
  MusicSection,
  MusicTrackContext,
  PlatformInfo,
  PlayerLoadResult,
  PlayerReloadResult,
  PlaylistPageData,
  PlaylistSummary,
  Profile,
  SearchResultsData,
  SignInState,
  StartDownloadRequest,
  TubioBridge,
  VideoCardItem,
  WatchProgressItem
} from '@shared/types'

const bridge: TubioBridge = {
  getPlatformInfo: () =>
    ipcRenderer.invoke(IPC_CHANNELS.PLATFORM_INFO) as Promise<PlatformInfo>,
  windowMinimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE) as Promise<void>,
  windowToggleMaximize: () =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE) as Promise<boolean>,
  windowClose: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE) as Promise<void>,
  isOnline: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_IS_ONLINE) as Promise<boolean>,
  listProfiles: () => ipcRenderer.invoke(IPC_CHANNELS.PROFILES_LIST) as Promise<Profile[]>,
  getActiveProfileId: () =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_GET_ACTIVE) as Promise<string | null>,
  selectProfile: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_SELECT, profileId) as Promise<Profile>,
  removeProfile: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_REMOVE, profileId) as Promise<Profile[]>,
  startSignIn: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_START_SIGN_IN) as Promise<SignInState>,
  cancelSignIn: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_CANCEL_SIGN_IN) as Promise<SignInState>,
  getSignInState: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_STATE) as Promise<SignInState>,
  copyText: (text: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_COPY_TEXT, text) as Promise<void>,
  openExternalUrl: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, url) as Promise<void>,
  showItemInFolder: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SHOW_IN_FOLDER, filePath) as Promise<void>,
  pickFolder: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_PICK_FOLDER) as Promise<string | null>,
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET) as Promise<AppSettings>,
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch) as Promise<AppSettings>,
  getHomeFeed: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FEED_GET_HOME, profileId) as Promise<HomeFeedResult>,
  getSubscriptionsFeed: (profileId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_GET_SUBSCRIPTIONS,
      profileId
    ) as Promise<HomeFeedSection[]>,
  getHistoryFeed: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FEED_GET_HISTORY, profileId) as Promise<VideoCardItem[]>,
  getPlaylists: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FEED_GET_PLAYLISTS, profileId) as Promise<PlaylistSummary[]>,
  getPlaylistDetail: (profileId: string, playlistId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_GET_PLAYLIST_DETAIL,
      profileId,
      playlistId
    ) as Promise<PlaylistPageData>,
  createPlaylist: (
    profileId: string,
    req: {
      title: string
      videoIds?: string[]
      privacy?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
    }
  ) =>
    ipcRenderer.invoke(IPC_CHANNELS.FEED_CREATE_PLAYLIST, profileId, req) as Promise<PlaylistSummary>,
  addVideoToPlaylist: (profileId: string, playlistId: string, videoId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_ADD_TO_PLAYLIST,
      profileId,
      playlistId,
      videoId
    ) as Promise<void>,
  removeVideoFromPlaylist: (profileId: string, playlistId: string, videoId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_REMOVE_FROM_PLAYLIST,
      profileId,
      playlistId,
      videoId
    ) as Promise<void>,
  getChannelPage: (profileId: string, channelId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_GET_CHANNEL,
      profileId,
      channelId
    ) as Promise<ChannelPageData>,
  getChannelTab: (
    profileId: string,
    req: {
      channelId: string
      tab: ChannelTabKind
      sort?: ChannelSortKind
      continuationToken?: string | null
    }
  ) => ipcRenderer.invoke(IPC_CHANNELS.FEED_GET_CHANNEL_TAB, profileId, req) as Promise<ChannelTabPage>,
  toggleSubscribe: (profileId: string, channelId: string, subscribe: boolean) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.FEED_TOGGLE_SUBSCRIBE,
      profileId,
      channelId,
      subscribe
    ) as Promise<boolean>,
  getTopicFeed: (profileId: string, topic: 'live' | 'gaming' | 'news' | 'sports') =>
    ipcRenderer.invoke(IPC_CHANNELS.FEED_GET_TOPIC, profileId, topic) as Promise<HomeFeedSection[]>,
  searchYouTube: (profileId: string, query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SEARCH_QUERY, profileId, query) as Promise<SearchResultsData>,
  getSearchSuggestions: (profileId: string, query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SEARCH_SUGGESTIONS, profileId, query) as Promise<string[]>,
  getMusicHome: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_HOME, profileId) as Promise<MusicHomeResult>,
  getMusicExplore: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_EXPLORE, profileId) as Promise<MusicExploreResult>,
  getMusicMoodCategory: (
    profileId: string,
    req: { browseId: string; params: string; title: string }
  ) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_MOOD_CATEGORY, profileId, req) as Promise<MusicPlaylistResult>,
  searchMusic: (profileId: string, query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_SEARCH, profileId, query) as Promise<MusicSection[]>,
  searchMusicDetailed: (profileId: string, query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_SEARCH_DETAILED, profileId, query) as Promise<MusicSearchResult>,
  getMusicPlaylist: (profileId: string, playlistId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.MUSIC_PLAYLIST,
      profileId,
      playlistId
    ) as Promise<MusicPlaylistResult>,
  getMusicAlbum: (profileId: string, albumId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_ALBUM, profileId, albumId) as Promise<MusicAlbumResult>,
  getMusicArtist: (profileId: string, artistId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_ARTIST, profileId, artistId) as Promise<MusicArtistPageData>,
  getMusicRadio: (profileId: string, videoId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_RADIO, profileId, videoId) as Promise<MusicItem[]>,
  getMusicLibrary: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_LIBRARY, profileId) as Promise<MusicLibraryData>,
  rateMusicTrack: (
    profileId: string,
    videoId: string,
    rating: 'like' | 'dislike' | 'none'
  ) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_RATE, profileId, videoId, rating) as Promise<void>,
  recordMusicPlay: (profileId: string, track: MusicItem, listenedSeconds: number) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.MUSIC_RECORD_PLAY,
      profileId,
      track,
      listenedSeconds
    ) as Promise<void>,
  getMusicStats: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_STATS, profileId) as Promise<MusicListeningStats>,
  loadMusicTrack: (profileId: string, track: MusicItem) =>
    ipcRenderer.invoke(IPC_CHANNELS.MUSIC_LOAD_TRACK, profileId, track) as Promise<MusicTrackContext>,
  resolveMusicVideo: (profileId: string, title: string, artist: string, currentId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.MUSIC_RESOLVE_VIDEO,
      profileId,
      title,
      artist,
      currentId
    ) as Promise<string>,
  prefetchVideo: (profileId: string, videoId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_PREFETCH, profileId, videoId) as Promise<void>,
  loadPlayerVideo: (profileId: string, videoId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_LOAD_VIDEO, profileId, videoId) as Promise<PlayerLoadResult>,
  reloadPlayerVideo: (profileId: string, videoId: string, reloadPlaybackContext: unknown) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.PLAYER_RELOAD_VIDEO,
      profileId,
      videoId,
      reloadPlaybackContext
    ) as Promise<PlayerReloadResult>,
  waaRpcPost: (endpoint: 'Create' | 'GenerateIT', bodyJson: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_WAA_POST, endpoint, bodyJson) as Promise<string>,
  saveWatchProgress: (entry) =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_SAVE_PROGRESS, entry) as Promise<void>,
  getContinueWatching: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_CONTINUE_LIST, profileId) as Promise<WatchProgressItem[]>,
  inspectDownload: (profileId: string, videoId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_INSPECT, profileId, videoId) as Promise<DownloadInspection>,
  startDownload: (req: StartDownloadRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_START, req) as Promise<DownloadJob>,
  listDownloads: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_LIST, profileId) as Promise<DownloadJob[]>,
  pauseDownload: (jobId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_PAUSE, jobId) as Promise<void>,
  resumeDownload: (jobId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_RESUME, jobId) as Promise<void>,
  retryDownload: (jobId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_RETRY, jobId) as Promise<void>,
  cancelDownload: (jobId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_CANCEL, jobId) as Promise<void>,
  deleteDownload: (jobId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_DELETE, jobId) as Promise<void>,
  onSignInStateChanged: (listener: (state: SignInState) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: SignInState): void => listener(state)
    ipcRenderer.on(IPC_CHANNELS.AUTH_STATE_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.AUTH_STATE_CHANGED, handler)
  },
  onDownloadsChanged: (listener: (jobs: DownloadJob[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, jobs: DownloadJob[]): void => listener(jobs)
    ipcRenderer.on(IPC_CHANNELS.DOWNLOADS_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DOWNLOADS_CHANGED, handler)
  },
  onWindowMaximizedChanged: (listener: (isMaximized: boolean) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, max: boolean): void => listener(max)
    ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler)
  }
}

contextBridge.exposeInMainWorld('tubio', bridge)
