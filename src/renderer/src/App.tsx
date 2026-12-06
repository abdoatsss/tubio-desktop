import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Play, X } from 'lucide-react'
import { createInitialSignInState } from '@shared/authStateMachine'
import type {
  AppSettings,
  DownloadJob,
  HomeFeedResult,
  MusicItem,
  NavSectionId,
  PlatformInfo,
  Profile,
  SignInState,
  VideoCardItem,
  WatchProgressItem
} from '@shared/types'
import {
  ChannelView,
  GridVideosView,
  HomeView,
  PlaylistDetailView,
  PlaylistsView,
  SearchView,
  SectionsFeedView
} from './components/BrowseViews'
import { DownloadDialog } from './components/DownloadDialog'
import { DownloadsView } from './components/DownloadsView'
import { MusicPlayerView, videoToMusicItem } from './components/MusicPlayerView'
import { MusicView } from './components/MusicView'
import { PlayerView } from './components/PlayerView'
import { PlaylistPickerDialog } from './components/PlaylistPickerDialog'
import { SettingsView } from './components/SettingsView'
import { Sidebar } from './components/Sidebar'
import { SignInDialog } from './components/SignInDialog'
import { TitleBar } from './components/TitleBar'
import { WhosWatching } from './components/WhosWatching'
import { botguardService } from './player/BotguardService'
import { startQuickDownload } from './utils/quickDownload'
import { IS_TV, pushTvBackHandler } from './utils/tvNavigation'
import './App.css'

const DEFAULT_SETTINGS: AppSettings = {
  navStyle: 'sidebar',
  locale: 'en',
  cardSize: 'comfortable',
  defaultQuality: '1080p',
  codecPreference: 'auto',
  defaultSpeed: 1,
  sponsorBlockEnabled: true,
  tvMode: false,
  downloadFolder: '',
  defaultDownloadQuality: '1080p',
  defaultAudioFormat: 'm4a',
  parallelDownloads: 2,
  chunksPerFile: 4,
  filenamePattern: '{title}',
  askDownloadQuality: true
}

/** '1080p' → 1080. TV boxes decode 4K poorly in a WebView, so TV plays up to the chosen quality only. */
function qualityHeight(label: string): number {
  const height = Number.parseInt(label, 10)
  return Number.isFinite(height) && height > 0 ? height : 1080
}

export function App(): React.JSX.Element {
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>({
    platform: 'darwin',
    isMaximized: false
  })
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [activeProfile, setActiveProfile] = useState<Profile | null>(null)
  const [activeNav, setActiveNav] = useState<NavSectionId>('home')
  const [activeVideo, setActiveVideo] = useState<VideoCardItem | null>(null)
  const [videoQueue, setVideoQueue] = useState<VideoCardItem[]>([])
  const [activeMusic, setActiveMusic] = useState<{
    track: MusicItem
    queue: MusicItem[]
    mode: 'song' | 'video'
  } | null>(null)
  const [musicUserQueue, setMusicUserQueue] = useState<MusicItem[]>([])
  const [playerMode, setPlayerMode] = useState<'full' | 'pip'>('full')
  const [openChannelId, setOpenChannelId] = useState<string | null>(null)
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null)
  const [openMusicArtistReq, setOpenMusicArtistReq] = useState<{
    id: string
    nonce: number
  } | null>(null)

  const [signInState, setSignInState] = useState<SignInState>(createInitialSignInState)
  const [signInOpen, setSignInOpen] = useState(false)

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [isOffline, setIsOffline] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchTrigger] = useState(0)
  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0)

  const [feed, setFeed] = useState<HomeFeedResult | null>(null)
  const [continueItems, setContinueItems] = useState<WatchProgressItem[]>([])
  const [feedLoading, setFeedLoading] = useState(false)
  const [feedError, setFeedError] = useState<string | null>(null)

  const [downloads, setDownloads] = useState<DownloadJob[]>([])
  const [downloadTarget, setDownloadTarget] = useState<VideoCardItem | null>(null)
  const [playlistTarget, setPlaylistTarget] = useState<VideoCardItem | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  const loadFeedForProfile = useCallback(async (profileId: string) => {
    setFeedLoading(true)
    setFeedError(null)
    try {
      const [homeRes, continueRes] = await Promise.all([
        window.tubio.getHomeFeed(profileId),
        window.tubio.getContinueWatching(profileId)
      ])
      setFeed(homeRes)
      setContinueItems(continueRes)
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Failed to load YouTube Home feed.')
    } finally {
      setFeedLoading(false)
    }
  }, [])

  useEffect(() => {
    void botguardService.init()
    void (async () => {
      const [info, loadedProfiles, currentSignIn, loadedSettings, online] =
        await Promise.all([
          window.tubio.getPlatformInfo(),
          window.tubio.listProfiles(),
          window.tubio.getSignInState(),
          window.tubio.getSettings(),
          window.tubio.isOnline()
        ])
      setPlatformInfo(info)
      setProfiles(loadedProfiles)
      setSignInState(currentSignIn)
      setSettings(loadedSettings)
      setIsOffline(!online)

      // Offline startup: jump straight to Downloads if there are saved files
      if (!online && loadedProfiles[0]) {
        const saved = await window.tubio.listDownloads(loadedProfiles[0].id)
        setDownloads(saved)
        if (saved.length > 0) {
          setActiveProfile(loadedProfiles[0])
          setActiveNav('downloads')
        }
      }
    })()

    const unsubMax = window.tubio.onWindowMaximizedChanged((isMaximized) => {
      setPlatformInfo((prev) => ({ ...prev, isMaximized }))
    })

    const unsubDownloads = window.tubio.onDownloadsChanged((nextJobs) => {
      setDownloads(nextJobs)
    })

    const unsubAuth = window.tubio.onSignInStateChanged((nextState) => {
      setSignInState(nextState)
      if (nextState.phase === 'authenticated' && nextState.profile) {
        const signedInProfile = nextState.profile
        setSignInOpen(false)
        setActiveProfile(signedInProfile)
        setActiveVideo(null)
        setActiveMusic(null)
        setActiveNav('home')
        void window.tubio.listProfiles().then(setProfiles)
        void window.tubio.listDownloads(signedInProfile.id).then(setDownloads)
        void loadFeedForProfile(signedInProfile.id)
      }
    })

    return () => {
      unsubMax()
      unsubDownloads()
      unsubAuth()
    }
  }, [loadFeedForProfile])

  const handleSelectProfile = async (profile: Profile): Promise<void> => {
    const updated = await window.tubio.selectProfile(profile.id)
    const online = await window.tubio.isOnline()
    setIsOffline(!online)
    setActiveProfile(updated)
    setActiveVideo(null)
    setActiveMusic(null)
    setVideoQueue([])
    setMusicUserQueue([])
    setPlayerMode('full')
    setOpenChannelId(null)
    setOpenPlaylistId(null)
    setFeed(null)
    void window.tubio.listDownloads(updated.id).then(setDownloads)
    if (!online) {
      setActiveNav('downloads')
    } else {
      setActiveNav('home')
      void loadFeedForProfile(updated.id)
    }
  }

  const handleStartSignIn = async (): Promise<void> => {
    setSignInOpen(true)
    await window.tubio.startSignIn()
  }

  const handleCancelSignIn = async (): Promise<void> => {
    setSignInOpen(false)
    await window.tubio.cancelSignIn()
  }

  const handleRemoveProfile = async (profileId: string): Promise<void> => {
    const remaining = await window.tubio.removeProfile(profileId)
    setProfiles(remaining)
    if (activeProfile?.id === profileId) {
      setActiveVideo(null)
      setActiveMusic(null)
      setActiveProfile(null)
      setFeed(null)
    }
  }

  const handleUpdateSettings = async (patch: Partial<AppSettings>): Promise<void> => {
    const next = await window.tubio.updateSettings(patch)
    setSettings(next)
  }

  const handleSelectNav = (nav: NavSectionId): void => {
    setActiveNav(nav)
    setOpenChannelId(null)
    setOpenPlaylistId(null)
  }

  const handlePlayOffline = (job: DownloadJob): void => {
    if (job.kind === 'audio') {
      setActiveVideo(null)
      setVideoQueue([])
      setMusicUserQueue([])
      setPlayerMode('full')
      setActiveMusic({
        track: {
          id: job.videoId,
          kind: 'song',
          title: job.title,
          subtitle: job.channelName,
          artistName: job.channelName,
          thumbnailUrl: job.thumbnailUrl,
          durationSeconds: job.durationSeconds,
          localMediaUrl: `tubio-media://${encodeURIComponent(job.id)}`
        },
        queue: downloads
          .filter((d) => d.status === 'completed' && d.kind === 'audio')
          .map((d) => ({
            id: d.videoId,
            kind: 'song',
            title: d.title,
            subtitle: d.channelName,
            artistName: d.channelName,
            thumbnailUrl: d.thumbnailUrl,
            durationSeconds: d.durationSeconds,
            localMediaUrl: `tubio-media://${encodeURIComponent(d.id)}`
          })),
        mode: 'song'
      })
      return
    }
    setActiveMusic(null)
    setMusicUserQueue([])
    setPlayerMode('full')
    setActiveVideo({
      id: job.videoId,
      title: job.title,
      channelName: job.channelName,
      publishedText: null,
      thumbnailUrl: job.thumbnailUrl,
      durationSeconds: job.durationSeconds,
      localMediaUrl: `tubio-media://${encodeURIComponent(job.id)}`,
      downloadId: job.id
    })
  }

  const startVideo = useCallback((video: VideoCardItem): void => {
    setActiveMusic(null)
    setMusicUserQueue([])
    setVideoQueue((prev) => prev.filter((item) => item.id !== video.id))
    setPlayerMode('full')
    setActiveVideo(video)
  }, [])

  const openSearchInPip = useCallback((): void => {
    setPlayerMode('pip')
    setOpenChannelId(null)
    setOpenPlaylistId(null)
    setActiveNav('search')
    setSearchFocusTrigger((n) => n + 1)
  }, [])

  const addToQueue = useCallback(
    (video: VideoCardItem): void => {
      if (activeMusic) {
        const musicItem = videoToMusicItem(video)
        setMusicUserQueue((prev) =>
          prev.some((item) => item.id === musicItem.id) ? prev : [...prev, musicItem]
        )
      } else {
        setVideoQueue((prev) => (prev.some((item) => item.id === video.id) ? prev : [...prev, video]))
      }
      showToast(`Added "${video.title}" to queue`)
    },
    [activeMusic, showToast]
  )

  const queuedIds = useMemo(
    () =>
      new Set(
        activeMusic ? musicUserQueue.map((item) => item.id) : videoQueue.map((item) => item.id)
      ),
    [activeMusic, musicUserQueue, videoQueue]
  )

  const removeFromVideoQueue = useCallback((videoId: string): void => {
    setVideoQueue((prev) => prev.filter((item) => item.id !== videoId))
  }, [])

  const clearVideoQueue = useCallback((): void => {
    setVideoQueue([])
  }, [])

  const playFromVideoQueue = useCallback((video: VideoCardItem): void => {
    setVideoQueue((prev) => prev.filter((item) => item.id !== video.id))
    setActiveVideo(video)
  }, [])

  const playNextFromVideoQueue = useCallback((): void => {
    const [next, ...rest] = videoQueue
    if (!next) return
    setVideoQueue(rest)
    setActiveVideo(next)
  }, [videoQueue])

  const requestSaveToPlaylist = useCallback((video: VideoCardItem): void => {
    setPlaylistTarget(video)
  }, [])

  const openChannelFromPlayer = useCallback((channelId: string): void => {
    setPlayerMode('pip')
    setOpenPlaylistId(null)
    setOpenChannelId(channelId)
  }, [])

  const openArtistFromMusicPlayer = useCallback((artistId: string): void => {
    setPlayerMode('pip')
    setOpenPlaylistId(null)
    setOpenChannelId(null)
    setActiveNav('music')
    setOpenMusicArtistReq({ id: artistId, nonce: Date.now() })
  }, [])

  const startMusicRadio = useCallback(
    async (track: MusicItem): Promise<void> => {
      if (!activeProfile) return
      setActiveVideo(null)
      setVideoQueue([])
      setMusicUserQueue([])
      setPlayerMode('full')
      setActiveMusic({ track, queue: [track], mode: 'song' })
      showToast(`Starting radio from "${track.title}"`)
      try {
        const radio = await window.tubio.getMusicRadio(activeProfile.id, track.id)
        if (radio.length > 0) {
          setActiveMusic((prev) =>
            prev && prev.track.id === track.id ? { ...prev, queue: radio } : prev
          )
        }
      } catch {
        // Fallback single-track playback already active
      }
    },
    [activeProfile, showToast]
  )

  /** Opens the quality dialog, or downloads right away when a quality was remembered. */
  const requestDownload = (video: VideoCardItem): void => {
    if (!activeProfile) return
    if (settings.askDownloadQuality) {
      setDownloadTarget(video)
      return
    }
    const profileId = activeProfile.id
    showToast('Preparing download…')
    void startQuickDownload(profileId, video, settings)
      .then((label) => {
        showToast(`Downloading in ${label}`)
        void window.tubio.listDownloads(profileId).then(setDownloads)
      })
      .catch((err: unknown) =>
        showToast(err instanceof Error ? err.message : 'Download failed to start.')
      )
  }

  /** Downloads aren't offered on TV. */
  const downloadHandler = IS_TV ? undefined : requestDownload

  const loadSubscriptions = useCallback(
    () =>
      activeProfile
        ? window.tubio.getSubscriptionsFeed(activeProfile.id)
        : Promise.resolve([]),
    [activeProfile]
  )

  const loadHistory = useCallback(
    () => (activeProfile ? window.tubio.getHistoryFeed(activeProfile.id) : Promise.resolve([])),
    [activeProfile]
  )

  const loadTopic = useCallback(
    (topic: 'live' | 'gaming' | 'news' | 'sports') =>
      activeProfile
        ? window.tubio.getTopicFeed(activeProfile.id, topic)
        : Promise.resolve([]),
    [activeProfile]
  )

  const hasFullPlayer = Boolean(activeProfile && (activeVideo || activeMusic) && playerMode === 'full')

  // Remote Back: close the top-most layer, then step back towards Home; at Home the app goes to the background.
  const tvBackRef = useRef<() => boolean>(() => false)
  useEffect(() => {
    tvBackRef.current = (): boolean => {
    if (signInOpen) {
      void handleCancelSignIn()
      return true
    }
    if (playlistTarget) {
      setPlaylistTarget(null)
      return true
    }
    if (!activeProfile) return false
    if ((activeVideo || activeMusic) && playerMode === 'full') {
      // The player closes its own menus first, then itself (its Escape handling).
      const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return true
    }
    if (openPlaylistId) {
      setOpenPlaylistId(null)
      return true
    }
    if (openChannelId) {
      setOpenChannelId(null)
      return true
    }
    if ((activeVideo || activeMusic) && playerMode === 'pip') {
      setPlayerMode('full')
      return true
    }
    if (activeNav !== 'home') {
      handleSelectNav('home')
      return true
    }
    return false
    }
  })
  useEffect(() => (IS_TV ? pushTvBackHandler(() => tvBackRef.current()) : undefined), [])

  return (
    <div className={`app-root ${!IS_TV && settings.tvMode ? 'tv-mode' : ''}`}>
      {!IS_TV && <TitleBar platformInfo={platformInfo} />}

      {activeProfile ? (
        <>
          <div
            className={`desktop-shell ${hasFullPlayer ? 'desktop-shell--underlay' : ''}`}
            inert={hasFullPlayer}
          >
            <Sidebar
              activeNav={activeNav}
              profile={activeProfile}
              platformInfo={platformInfo}
              locale={settings.locale}
              downloads={downloads}
              onSelectNav={handleSelectNav}
              onSwitchProfile={() => {
                setActiveVideo(null)
                setActiveMusic(null)
                setVideoQueue([])
                setMusicUserQueue([])
                setPlayerMode('full')
                setActiveProfile(null)
              }}
            />

            <main className="desktop-main">
              {openPlaylistId ? (
                <PlaylistDetailView
                  profileId={activeProfile.id}
                  playlistId={openPlaylistId}
                  queuedIds={queuedIds}
                  onBack={() => setOpenPlaylistId(null)}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                />
              ) : openChannelId ? (
                <ChannelView
                  profileId={activeProfile.id}
                  channelId={openChannelId}
                  queuedIds={queuedIds}
                  onBack={() => setOpenChannelId(null)}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                  onOpenPlaylist={(pid) => setOpenPlaylistId(pid)}
                />
              ) : activeNav === 'home' ? (
                <HomeView
                  profile={activeProfile}
                  feed={feed}
                  continueItems={continueItems}
                  loading={feedLoading}
                  error={feedError}
                  settings={settings}
                  queuedIds={queuedIds}
                  onRefresh={() => void loadFeedForProfile(activeProfile.id)}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                  onPrefetch={(v) => void window.tubio.prefetchVideo(activeProfile.id, v.id)}
                  onSignIn={() => void handleStartSignIn()}
                  onOpenChannel={(cid) => setOpenChannelId(cid)}
                />
              ) : activeNav === 'search' ? (
                <SearchView
                  profileId={activeProfile.id}
                  query={searchQuery}
                  searchTrigger={searchTrigger}
                  focusTrigger={searchFocusTrigger}
                  queuedIds={queuedIds}
                  onQueryChange={setSearchQuery}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                  onPrefetch={(v) => void window.tubio.prefetchVideo(activeProfile.id, v.id)}
                  onOpenChannel={(cid) => setOpenChannelId(cid)}
                  onOpenPlaylist={(pid) => setOpenPlaylistId(pid)}
                />
              ) : activeNav === 'music' ? (
                <MusicView
                  profileId={activeProfile.id}
                  openArtistRequest={openMusicArtistReq}
                  queuedIds={queuedIds}
                  onPlayTrack={(track, queue, mode) => {
                    setActiveVideo(null)
                    setVideoQueue([])
                    setMusicUserQueue([])
                    setPlayerMode('full')
                    setActiveMusic({ track, queue, mode })
                  }}
                  onStartRadio={(track) => void startMusicRadio(track)}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={IS_TV ? undefined : (v) => requestDownload({ ...v, downloadKind: 'music' })}
                  onOpenYouTubePlaylist={(pid) => setOpenPlaylistId(pid)}
                />
              ) : activeNav === 'subscriptions' ? (
                <SectionsFeedView
                  key={`subs-${activeProfile.id}`}
                  title="Subscriptions"
                  emptyMessage="Sign in with Google to see your Subscriptions feed."
                  loadSections={loadSubscriptions}
                  queuedIds={queuedIds}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                  onPrefetch={(v) => void window.tubio.prefetchVideo(activeProfile.id, v.id)}
                />
              ) : activeNav === 'history' ? (
                <GridVideosView
                  key={`history-${activeProfile.id}`}
                  title="History"
                  emptyMessage="Videos you watch will appear here."
                  loadVideos={loadHistory}
                  queuedIds={queuedIds}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                />
              ) : activeNav === 'playlists' ? (
                <PlaylistsView
                  key={`playlists-${activeProfile.id}`}
                  profileId={activeProfile.id}
                  onOpenPlaylist={(pid) => setOpenPlaylistId(pid)}
                />
              ) : activeNav === 'downloads' ? (
                <DownloadsView
                  downloads={downloads}
                  isOffline={isOffline}
                  onPlayOffline={handlePlayOffline}
                />
              ) : activeNav === 'live' ||
                activeNav === 'gaming' ||
                activeNav === 'news' ||
                activeNav === 'sports' ? (
                <SectionsFeedView
                  key={`topic-${activeProfile.id}-${activeNav}`}
                  title={activeNav[0]!.toUpperCase() + activeNav.slice(1)}
                  emptyMessage="No items returned for this category."
                  loadSections={() => loadTopic(activeNav)}
                  queuedIds={queuedIds}
                  onPlay={startVideo}
                  onAddToQueue={addToQueue}
                  onSaveToPlaylist={requestSaveToPlaylist}
                  onDownload={downloadHandler}
                  onPrefetch={(v) => void window.tubio.prefetchVideo(activeProfile.id, v.id)}
                />
              ) : (
                <SettingsView
                  profile={activeProfile}
                  settings={settings}
                  onUpdate={(patch) => void handleUpdateSettings(patch)}
                  onSwitchProfile={() => setActiveProfile(null)}
                  onSignIn={() => void handleStartSignIn()}
                  onSignOut={(id) => void handleRemoveProfile(id)}
                />
              )}
            </main>
          </div>

          {!activeVideo && !activeMusic && videoQueue.length > 0 && (
            <div className="app-queue-pill glass-surface">
              <span className="app-queue-pill-label">Queue · {videoQueue.length}</span>
              <button
                type="button"
                className="app-queue-pill-play"
                onClick={() => {
                  setPlayerMode('full')
                  playNextFromVideoQueue()
                }}
              >
                <Play size={12} fill="currentColor" strokeWidth={0} />
                <span>Play</span>
              </button>
              <button
                type="button"
                className="app-queue-pill-clear"
                aria-label="Clear queue"
                onClick={clearVideoQueue}
              >
                <X size={13} strokeWidth={2} />
              </button>
            </div>
          )}

          {activeVideo ? (
            <PlayerView
              key={`${activeVideo.id}:${activeVideo.localMediaUrl ?? ''}`}
              profileId={activeProfile.id}
              video={activeVideo}
              platformInfo={platformInfo}
              qualityCeiling={IS_TV ? qualityHeight(settings.defaultQuality) : undefined}
              isPip={playerMode === 'pip'}
              queue={videoQueue}
              onBack={() => {
                setActiveVideo(null)
                setVideoQueue([])
                setPlayerMode('full')
                void window.tubio.getContinueWatching(activeProfile.id).then(setContinueItems)
              }}
              onOpenSearchInPip={openSearchInPip}
              onExpandFromPip={() => setPlayerMode('full')}
              onDownloadVideo={downloadHandler}
              onSaveToPlaylist={requestSaveToPlaylist}
              onOpenChannel={openChannelFromPlayer}
              onSelectVideo={(v) => setActiveVideo(v)}
              onAddToQueue={addToQueue}
              onRemoveFromQueue={removeFromVideoQueue}
              onClearQueue={clearVideoQueue}
              onPlayFromQueue={playFromVideoQueue}
              onPlayNextFromQueue={playNextFromVideoQueue}
            />
          ) : activeMusic ? (
            <MusicPlayerView
              profileId={activeProfile.id}
              initialTrack={activeMusic.track}
              queue={activeMusic.queue}
              userQueue={musicUserQueue}
              initialMode={activeMusic.mode}
              platformInfo={platformInfo}
              isPip={playerMode === 'pip'}
              onBack={() => {
                setActiveMusic(null)
                setMusicUserQueue([])
                setPlayerMode('full')
              }}
              onOpenSearchInPip={openSearchInPip}
              onExpandFromPip={() => setPlayerMode('full')}
              onOpenArtist={openArtistFromMusicPlayer}
              onSaveToPlaylist={requestSaveToPlaylist}
              onDownload={downloadHandler}
              onNotify={showToast}
              onAddVideoToQueue={addToQueue}
              onRemoveFromUserQueue={(videoId) =>
                setMusicUserQueue((prev) => prev.filter((item) => item.id !== videoId))
              }
              onClearUserQueue={() => setMusicUserQueue([])}
              onShiftUserQueue={() => setMusicUserQueue((prev) => prev.slice(1))}
            />
          ) : null}
        </>
      ) : (
        <WhosWatching
          profiles={profiles}
          onSelectProfile={(p) => void handleSelectProfile(p)}
          onAddProfile={() => void handleStartSignIn()}
          onRemoveProfile={(id) => void handleRemoveProfile(id)}
        />
      )}

      <SignInDialog
        open={signInOpen}
        signInState={signInState}
        onCancel={() => void handleCancelSignIn()}
        onRetry={() => void handleStartSignIn()}
      />

      {toast && (
        <div className="app-toast glass-surface" role="status">
          {toast}
        </div>
      )}

      {activeProfile && (
        <>
          {!IS_TV && (
          <DownloadDialog
            key={downloadTarget?.id ?? 'none'}
            profileId={activeProfile.id}
            video={downloadTarget}
            settings={settings}
            onClose={() => setDownloadTarget(null)}
            onStarted={() => void window.tubio.listDownloads(activeProfile.id).then(setDownloads)}
            onRememberQuality={(preset) =>
              void handleUpdateSettings({ defaultDownloadQuality: preset, askDownloadQuality: false })
            }
          />
          )}

          <PlaylistPickerDialog
            key={playlistTarget ? `pl-${playlistTarget.id}` : 'pl-none'}
            profile={activeProfile}
            video={playlistTarget}
            onClose={() => setPlaylistTarget(null)}
            onSignIn={() => void handleStartSignIn()}
            onSaved={(plTitle) => showToast(`Saved to "${plTitle}"`)}
          />
        </>
      )}
    </div>
  )
}
