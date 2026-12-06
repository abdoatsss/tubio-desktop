import type { SabrFormat } from 'googlevideo/shared-types'

export type ProfileKind = 'google' | 'guest'

export interface Profile {
  id: string
  kind: ProfileKind
  name: string
  handle: string | null
  avatarUrl: string | null
  avatarColor: string
  createdAt: number
  lastUsedAt: number
}

export type SignInPhase =
  | 'idle'
  | 'requesting_code'
  | 'awaiting_user'
  | 'completing'
  | 'authenticated'
  | 'error'

export interface SignInPendingPayload {
  userCode: string
  verificationUrl: string
  prefilledUrl: string
  qrDataUrl: string
  expiresAt: number
  intervalSeconds: number
}

export type SignInErrorCode =
  | 'access_denied'
  | 'expired_token'
  | 'network_error'
  | 'storage_unavailable'
  | 'cancelled'
  | 'unknown'

export interface SignInState {
  phase: SignInPhase
  pending: SignInPendingPayload | null
  profile: Profile | null
  errorMessage: string | null
  errorCode: SignInErrorCode | null
}

export type NavSectionId =
  | 'search'
  | 'home'
  | 'subscriptions'
  | 'history'
  | 'playlists'
  | 'downloads'
  | 'music'
  | 'live'
  | 'gaming'
  | 'news'
  | 'sports'
  | 'settings'

export type NavStyle = 'sidebar' | 'tabs'
export type AppLocale = 'en' | 'de'
export type CardSize = 'compact' | 'comfortable'
export type VideoCodecPref = 'auto' | 'avc1' | 'vp9' | 'av01'
export type AudioFormatPref = 'm4a' | 'opus'

export interface AppSettings {
  navStyle: NavStyle
  locale: AppLocale
  cardSize: CardSize
  defaultQuality: string
  codecPreference: VideoCodecPref
  defaultSpeed: number
  sponsorBlockEnabled: boolean
  tvMode: boolean
  /** '' = keep downloads inside Tubio's private library; otherwise a folder the user picked. */
  downloadFolder: string
  defaultDownloadQuality: string
  /** false = skip the quality dialog and download straight away with defaultDownloadQuality. */
  askDownloadQuality: boolean
  defaultAudioFormat: AudioFormatPref
  parallelDownloads: number
  chunksPerFile: number
  filenamePattern: string
}

export interface VideoCardItem {
  id: string
  title: string
  channelName: string
  channelId?: string | null
  publishedText: string | null
  thumbnailUrl: string
  heroThumbnailUrl?: string
  description?: string | null
  durationSeconds?: number
  progressFraction?: number
  localMediaUrl?: string | null
  downloadId?: string | null
  downloadKind?: 'video' | 'music'
}

export interface HomeFeedSection {
  id: string
  title: string
  items: VideoCardItem[]
}

export interface HomeFeedResult {
  source: 'authenticated_home' | 'guest_explore_fallback' | 'empty'
  accountSignedIn: boolean
  notice: string | null
  sections: HomeFeedSection[]
  fetchedAt: number
}

export type MusicItemKind = 'song' | 'video' | 'playlist' | 'album'

export interface MusicItem {
  id: string
  kind: MusicItemKind
  title: string
  subtitle: string
  artistName: string
  artistId?: string | null
  albumId?: string | null
  albumTitle?: string | null
  thumbnailUrl: string
  playlistId?: string | null
  durationSeconds?: number
  durationText?: string | null
  localMediaUrl?: string | null
}

export interface SyncedLyricLine {
  timeMs: number
  text: string
}

export interface MusicLyricsData {
  source: 'lrclib-synced' | 'lrclib-plain' | 'youtube' | 'none'
  syncedLines: SyncedLyricLine[]
  plainText: string | null
}

export interface MusicMoodCategory {
  id: string
  title: string
  params: string
  accentColor: string | null
}

export interface MusicArtistSummary {
  id: string
  name: string
  subtitle: string | null
  thumbnailUrl: string
}

export interface MusicSection {
  id: string
  title: string
  items: MusicItem[]
}

export interface MusicHomeResult {
  sections: MusicSection[]
  quickPicks: MusicItem[]
  fetchedAt: number
}

export interface MusicExploreResult {
  newReleases: MusicItem[]
  trending: MusicItem[]
  newVideos: MusicItem[]
  moods: MusicMoodCategory[]
}

export interface MusicSearchResult {
  query: string
  songs: MusicItem[]
  videos: MusicItem[]
  albums: MusicItem[]
  artists: MusicArtistSummary[]
  playlists: MusicItem[]
}

export interface MusicPlaylistResult {
  id: string
  title: string
  subtitle: string
  thumbnailUrl: string
  tracks: MusicItem[]
}

export interface MusicAlbumResult {
  id: string
  title: string
  subtitle: string
  artistName: string
  artistId: string | null
  year: string | null
  thumbnailUrl: string
  tracks: MusicItem[]
}

export interface MusicArtistSection {
  title: string
  items: MusicItem[]
  relatedArtists: MusicArtistSummary[]
}

export interface MusicArtistPageData {
  id: string
  channelId: string | null
  name: string
  description: string | null
  subscriberText: string | null
  avatarUrl: string
  bannerUrl: string | null
  isSubscribed: boolean
  topSongs: MusicItem[]
  sections: MusicArtistSection[]
}

export interface MusicLibraryData {
  likedSongs: MusicItem[]
  recentlyPlayed: MusicItem[]
  playlists: PlaylistSummary[]
  signedIn: boolean
}

export interface MusicListeningStats {
  totalPlays: number
  totalSeconds: number
  topSongs: Array<{
    track: MusicItem
    playCount: number
    lastPlayedAt: number
  }>
  topArtists: Array<{
    artistName: string
    artistId: string | null
    thumbnailUrl: string
    playCount: number
  }>
}

export interface MusicTrackContext {
  track: MusicItem
  audioStreamUrl: string | null
  videoCounterpartId: string | null
  lyrics: string | null
  lyricsData?: MusicLyricsData
  upNext: MusicItem[]
}

export interface ChannelSummary {
  id: string
  name: string
  handle: string | null
  avatarUrl: string
  subscriberText: string | null
}

export type ChannelTabKind = 'videos' | 'shorts' | 'live' | 'playlists'
export type ChannelSortKind = 'latest' | 'popular' | 'oldest'

export interface ChannelTabPage {
  tab: ChannelTabKind
  sort: ChannelSortKind
  items: VideoCardItem[]
  playlists: PlaylistSummary[]
  hasMore: boolean
  continuationToken: string | null
  availableSorts: ChannelSortKind[]
}

export interface ChannelPageData {
  id: string
  name: string
  handle: string | null
  subscriberText: string | null
  avatarUrl: string
  bannerUrl: string | null
  description: string | null
  isSubscribed: boolean
  availableTabs: ChannelTabKind[]
  videos: VideoCardItem[]
  videosContinuationToken: string | null
  videosHasMore: boolean
  availableSorts: ChannelSortKind[]
}

export interface PlaylistSummary {
  id: string
  title: string
  subtitle: string
  thumbnailUrl: string
}

export interface PlaylistPageData {
  id: string
  title: string
  subtitle: string
  thumbnailUrl: string | null
  items: VideoCardItem[]
}

export interface SearchResultsData {
  query: string
  videos: VideoCardItem[]
  channels: ChannelSummary[]
  playlists: PlaylistSummary[]
}

export interface WatchChapter {
  title: string
  startSeconds: number
}

export interface SponsorSegment {
  category: string
  startSeconds: number
  endSeconds: number
}

export interface SabrClientInfo {
  osName: string
  osVersion: string
  clientName: number
  clientVersion: string
}

export interface PlayerSubtitleTrack {
  label: string
  languageCode: string
  url: string
  isAutoGenerated: boolean
}

export interface DirectStreamOption {
  itag: number
  url: string
  mimeType: string
  qualityLabel: string
  height: number | null
  fps: number | null
  hasVideo: boolean
  hasAudio: boolean
  bitrate: number
  contentLength: number | null
  audioTrackId?: string | null
  audioTrackLabel?: string | null
  audioLanguageCode?: string | null
  isOriginalAudio?: boolean
}

export interface PlayerLoadResult {
  videoId: string
  title: string
  channelName: string
  channelId: string | null
  publishedText: string | null
  description: string | null
  durationSeconds: number
  thumbnailUrl: string
  isLive: boolean
  isPostLiveDVR: boolean
  dashManifestXml: string | null
  hlsManifestUrl: string | null
  dashManifestUrl: string | null
  serverAbrStreamingUrl: string | null
  ustreamerConfig: string | null
  sabrFormats: SabrFormat[]
  directVideoStreams: DirectStreamOption[]
  directAudioStreams: DirectStreamOption[]
  clientInfo: SabrClientInfo
  subtitles: PlayerSubtitleTrack[]
  chapters: WatchChapter[]
  upNext: VideoCardItem[]
  sponsorSegments: SponsorSegment[]
  resumeSeconds: number
}

export interface PlayerReloadResult {
  serverAbrStreamingUrl: string | null
  ustreamerConfig: string | null
}

export interface DownloadOption {
  id: string
  kind: 'video' | 'audio'
  label: string
  container: 'mp4' | 'webm' | 'm4a' | 'opus'
  videoItag: number | null
  audioItag: number | null
  height: number | null
  codecLabel: string
  estimatedBytes: number | null
}

export interface DownloadAudioTrack {
  id: string
  label: string
  languageCode: string | null
  isOriginal: boolean
  aacItag: number | null
  opusItag: number | null
  aacEstimatedBytes: number | null
  opusEstimatedBytes: number | null
}

export interface DownloadInspection {
  videoId: string
  title: string
  channelName: string
  durationSeconds: number
  thumbnailUrl: string
  videoOptions: DownloadOption[]
  audioOptions: DownloadOption[]
  audioTracks?: DownloadAudioTrack[]
  subtitles: PlayerSubtitleTrack[]
  defaultFolder: string
}

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'muxing'
  | 'paused'
  | 'completed'
  | 'error'
  | 'cancelled'

export interface DownloadJob {
  id: string
  profileId: string
  videoId: string
  title: string
  channelName: string
  thumbnailUrl: string
  kind: 'video' | 'audio'
  qualityLabel: string
  container: string
  outputPath: string
  subtitlePaths: string[]
  status: DownloadStatus
  stageText: string
  progress: number
  downloadedBytes: number
  totalBytes: number
  speedBytesPerSec: number
  errorMessage: string | null
  durationSeconds: number
  watchPositionSeconds: number
  createdAt: number
  completedAt: number | null
}

export interface WatchProgressItem {
  videoId: string
  title: string
  channelName: string
  thumbnailUrl: string
  positionSeconds: number
  durationSeconds: number
  updatedAt: number
}

export interface PlatformInfo {
  platform: 'darwin' | 'win32' | 'linux' | 'tv'
  isMaximized: boolean
}

export interface StartDownloadRequest {
  profileId: string
  videoId: string
  kind: 'video' | 'audio'
  videoItag: number | null
  audioItag: number | null
  audioTrackId?: string | null
  container: 'mp4' | 'webm' | 'm4a' | 'opus'
  qualityLabel: string
  preferredThumbnailUrl?: string | null
  subtitleLangs: string[]
  destinationFolder: string
  filename: string
}

export interface TubioBridge {
  getPlatformInfo: () => Promise<PlatformInfo>
  windowMinimize: () => Promise<void>
  windowToggleMaximize: () => Promise<boolean>
  windowClose: () => Promise<void>
  isOnline: () => Promise<boolean>
  listProfiles: () => Promise<Profile[]>
  getActiveProfileId: () => Promise<string | null>
  selectProfile: (profileId: string) => Promise<Profile>
  removeProfile: (profileId: string) => Promise<Profile[]>
  startSignIn: () => Promise<SignInState>
  cancelSignIn: () => Promise<SignInState>
  getSignInState: () => Promise<SignInState>
  copyText: (text: string) => Promise<void>
  openExternalUrl: (url: string) => Promise<void>
  showItemInFolder: (filePath: string) => Promise<void>
  pickFolder: () => Promise<string | null>
  getSettings: () => Promise<AppSettings>
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  getHomeFeed: (profileId: string) => Promise<HomeFeedResult>
  getSubscriptionsFeed: (profileId: string) => Promise<HomeFeedSection[]>
  getHistoryFeed: (profileId: string) => Promise<VideoCardItem[]>
  getPlaylists: (profileId: string) => Promise<PlaylistSummary[]>
  getPlaylistDetail: (profileId: string, playlistId: string) => Promise<PlaylistPageData>
  createPlaylist: (
    profileId: string,
    req: {
      title: string
      videoIds?: string[]
      privacy?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
    }
  ) => Promise<PlaylistSummary>
  addVideoToPlaylist: (profileId: string, playlistId: string, videoId: string) => Promise<void>
  removeVideoFromPlaylist: (profileId: string, playlistId: string, videoId: string) => Promise<void>
  getChannelPage: (profileId: string, channelId: string) => Promise<ChannelPageData>
  getChannelTab: (
    profileId: string,
    req: {
      channelId: string
      tab: ChannelTabKind
      sort?: ChannelSortKind
      continuationToken?: string | null
    }
  ) => Promise<ChannelTabPage>
  toggleSubscribe: (profileId: string, channelId: string, subscribe: boolean) => Promise<boolean>
  getTopicFeed: (profileId: string, topic: 'live' | 'gaming' | 'news' | 'sports') => Promise<HomeFeedSection[]>
  searchYouTube: (profileId: string, query: string) => Promise<SearchResultsData>
  getSearchSuggestions: (profileId: string, query: string) => Promise<string[]>
  getMusicHome: (profileId: string) => Promise<MusicHomeResult>
  getMusicExplore: (profileId: string) => Promise<MusicExploreResult>
  getMusicMoodCategory: (
    profileId: string,
    req: { browseId: string; params: string; title: string }
  ) => Promise<MusicPlaylistResult>
  searchMusic: (profileId: string, query: string) => Promise<MusicSection[]>
  searchMusicDetailed: (profileId: string, query: string) => Promise<MusicSearchResult>
  getMusicPlaylist: (profileId: string, playlistId: string) => Promise<MusicPlaylistResult>
  getMusicAlbum: (profileId: string, albumId: string) => Promise<MusicAlbumResult>
  getMusicArtist: (profileId: string, artistId: string) => Promise<MusicArtistPageData>
  getMusicRadio: (profileId: string, videoId: string) => Promise<MusicItem[]>
  getMusicLibrary: (profileId: string) => Promise<MusicLibraryData>
  rateMusicTrack: (
    profileId: string,
    videoId: string,
    rating: 'like' | 'dislike' | 'none'
  ) => Promise<void>
  recordMusicPlay: (profileId: string, track: MusicItem, listenedSeconds: number) => Promise<void>
  getMusicStats: (profileId: string) => Promise<MusicListeningStats>
  loadMusicTrack: (profileId: string, track: MusicItem) => Promise<MusicTrackContext>
  resolveMusicVideo: (profileId: string, title: string, artist: string, currentId: string) => Promise<string>
  prefetchVideo: (profileId: string, videoId: string) => Promise<void>
  loadPlayerVideo: (profileId: string, videoId: string) => Promise<PlayerLoadResult>
  reloadPlayerVideo: (profileId: string, videoId: string, reloadPlaybackContext: unknown) => Promise<PlayerReloadResult>
  waaRpcPost: (endpoint: 'Create' | 'GenerateIT', bodyJson: string) => Promise<string>
  saveWatchProgress: (entry: {
    profileId: string
    videoId: string
    title: string
    channelName: string
    thumbnailUrl: string
    positionSeconds: number
    durationSeconds: number
  }) => Promise<void>
  getContinueWatching: (profileId: string) => Promise<WatchProgressItem[]>
  inspectDownload: (profileId: string, videoId: string) => Promise<DownloadInspection>
  startDownload: (req: StartDownloadRequest) => Promise<DownloadJob>
  listDownloads: (profileId: string) => Promise<DownloadJob[]>
  pauseDownload: (jobId: string) => Promise<void>
  resumeDownload: (jobId: string) => Promise<void>
  retryDownload: (jobId: string) => Promise<void>
  cancelDownload: (jobId: string) => Promise<void>
  deleteDownload: (jobId: string) => Promise<void>
  onSignInStateChanged: (listener: (state: SignInState) => void) => () => void
  onDownloadsChanged: (listener: (jobs: DownloadJob[]) => void) => () => void
  onWindowMaximizedChanged: (listener: (isMaximized: boolean) => void) => () => void
}
