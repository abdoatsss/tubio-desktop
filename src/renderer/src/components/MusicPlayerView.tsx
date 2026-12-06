import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Download,
  Gauge,
  Heart,
  LoaderCircle,
  Maximize2,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type { MusicItem, MusicTrackContext, PlatformInfo, VideoCardItem } from '@shared/types'
import { attachSabrPlayback, type SabrSessionHandle } from '../player/sabrPlayback'
import { formatClock } from '../utils/formatClock'
import { useMediaSession } from '../utils/mediaSession'
import { IS_TV, focusTvDefault, onTvMediaKey, pushTvBackHandler } from '../utils/tvNavigation'
import { PlayerView } from './PlayerView'
import './MusicPlayerView.css'

type RepeatMode = 'off' | 'all' | 'one'
type MusicPopover = 'speed' | 'sleep' | null
const MUSIC_SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const
const SLEEP_PRESETS_MIN = [15, 30, 45, 60] as const

interface MusicPlayerViewProps {
  profileId: string
  initialTrack: MusicItem
  queue: MusicItem[]
  userQueue?: MusicItem[]
  initialMode: 'song' | 'video'
  platformInfo: PlatformInfo
  isPip?: boolean
  onBack: () => void
  onOpenSearchInPip?: () => void
  onExpandFromPip?: () => void
  onOpenArtist?: (artistId: string) => void
  onSaveToPlaylist?: (video: VideoCardItem) => void
  onDownload?: (video: VideoCardItem) => void
  onAddVideoToQueue?: (video: VideoCardItem) => void
  onRemoveFromUserQueue?: (videoId: string) => void
  onClearUserQueue?: () => void
  onShiftUserQueue?: () => void
  onNotify?: (message: string) => void
}

export function MusicPlayerView({
  profileId,
  initialTrack,
  queue,
  userQueue = [],
  initialMode,
  platformInfo,
  isPip = false,
  onBack,
  onOpenSearchInPip,
  onExpandFromPip,
  onOpenArtist,
  onSaveToPlaylist,
  onDownload,
  onAddVideoToQueue,
  onRemoveFromUserQueue,
  onClearUserQueue,
  onShiftUserQueue,
  onNotify
}: MusicPlayerViewProps): React.JSX.Element {
  const audioRef = useRef<HTMLAudioElement>(null)
  const sabrHandleRef = useRef<SabrSessionHandle | null>(null)
  const activeLoadIdRef = useRef<string>('')
  const sabrAttemptedRef = useRef<boolean>(false)
  const playRecordedRef = useRef<{ trackId: string; recorded: boolean }>({
    trackId: '',
    recorded: false
  })
  const activeLyricRef = useRef<HTMLButtonElement | null>(null)
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null)
  const modeSwitchTimeRef = useRef<number>(0)
  const queueRef = useRef(queue)
  useEffect(() => {
    queueRef.current = queue
  }, [queue])
  const [mode, setMode] = useState<'song' | 'video'>(initialMode)
  const [track, setTrack] = useState<MusicItem>(initialTrack)
  const [context, setContext] = useState<MusicTrackContext | null>(null)
  const [videoTargetId, setVideoTargetId] = useState<string | null>(
    initialMode === 'video' ? initialTrack.id : null
  )
  const [videoStartSeconds, setVideoStartSeconds] = useState<number | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [switchingVideo, setSwitchingVideo] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
  const [liked, setLiked] = useState(false)
  const [shuffleOn, setShuffleOn] = useState(false)
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off')
  const [playbackRate, setPlaybackRate] = useState(1)
  const [activePopover, setActivePopover] = useState<MusicPopover>(null)
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null)
  const [sleepEndOfTrack, setSleepEndOfTrack] = useState(false)
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null)
  const [activeTab, setActiveTab] = useState<'upnext' | 'lyrics'>('upnext')
  const [localQueuedTracks, setLocalQueuedTracks] = useState<MusicItem[]>([])

  const queuedTracks = onAddVideoToQueue ? userQueue : localQueuedTracks
  const queuedIds = useMemo(() => new Set(queuedTracks.map((q) => q.id)), [queuedTracks])

  const addVideoToQueue = useCallback(
    (video: VideoCardItem) => {
      if (onAddVideoToQueue) {
        onAddVideoToQueue(video)
        return
      }
      const item = videoToMusicItem(video)
      setLocalQueuedTracks((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]))
    },
    [onAddVideoToQueue]
  )

  const removeFromQueue = useCallback(
    (videoId: string) => {
      if (onRemoveFromUserQueue) {
        onRemoveFromUserQueue(videoId)
        return
      }
      setLocalQueuedTracks((prev) => prev.filter((t) => t.id !== videoId))
    },
    [onRemoveFromUserQueue]
  )

  const clearQueue = useCallback(() => {
    if (onClearUserQueue) {
      onClearUserQueue()
      return
    }
    setLocalQueuedTracks([])
  }, [onClearUserQueue])

  const shiftQueue = useCallback((): MusicItem | undefined => {
    const first = queuedTracks[0]
    if (!first) return undefined
    if (onShiftUserQueue) {
      onShiftUserQueue()
    } else {
      setLocalQueuedTracks((prev) => prev.slice(1))
    }
    return first
  }, [onShiftUserQueue, queuedTracks])

  const cleanupAudioSabr = useCallback(() => {
    sabrHandleRef.current?.dispose()
    sabrHandleRef.current = null
  }, [])

  const startSabrAudio = useCallback(
    async (videoId: string, startSeconds = 0) => {
      const el = audioRef.current
      if (!el || sabrAttemptedRef.current) return
      sabrAttemptedRef.current = true
      cleanupAudioSabr()
      try {
        const handle = await attachSabrPlayback({
          mediaElement: el,
          profileId,
          videoId,
          maxHeight: 0,
          startSeconds,
          isDisposed: () => activeLoadIdRef.current !== videoId
        })
        if (handle && activeLoadIdRef.current === videoId) {
          sabrHandleRef.current = handle
        } else {
          handle?.dispose()
        }
      } catch {
        // Leave current error UI non-fatal
      }
    },
    [cleanupAudioSabr, profileId]
  )

  const loadSong = useCallback(
    async (target: MusicItem, startAtSeconds = 0) => {
      activeLoadIdRef.current = target.id
      sabrAttemptedRef.current = false
      playRecordedRef.current = { trackId: target.id, recorded: false }
      modeSwitchTimeRef.current = startAtSeconds
      cleanupAudioSabr()
      setLoading(true)
      setLiked(false)
      setCurrentTime(startAtSeconds)
      setDuration(target.durationSeconds ?? 0)
      setTrack(target)
      setVideoTargetId(target.kind === 'video' ? target.id : null)
      if (startAtSeconds === 0) setVideoStartSeconds(undefined)
      try {
        if (target.localMediaUrl && audioRef.current) {
          const audioEl = audioRef.current
          audioEl.src = target.localMediaUrl
          if (startAtSeconds > 0) {
            const seekLocal = (): void => {
              if (activeLoadIdRef.current === target.id && Number.isFinite(audioEl.duration)) {
                audioEl.currentTime = Math.min(audioEl.duration, startAtSeconds)
              }
            }
            if (audioEl.readyState >= 1) seekLocal()
            else audioEl.addEventListener('loadedmetadata', seekLocal, { once: true })
          }
          await audioEl.play().catch(() => undefined)
          setContext({
            track: target,
            audioStreamUrl: target.localMediaUrl,
            videoCounterpartId: null,
            lyrics: null,
            lyricsData: undefined,
            upNext: queueRef.current
          })
          // Enrich with lyrics/Up Next when online without blocking local playback
          void window.tubio
            .loadMusicTrack(profileId, target)
            .then((ctx) => {
              if (activeLoadIdRef.current !== target.id) return
              setContext({ ...ctx, track: { ...ctx.track, localMediaUrl: target.localMediaUrl } })
              setVideoTargetId((prev) => prev ?? ctx.videoCounterpartId)
            })
            .catch(() => undefined)
          return
        }

        // Load lyrics / Up Next in parallel without blocking SABR playback or spinner clearance.
        void window.tubio
          .loadMusicTrack(profileId, target)
          .then((ctx) => {
            if (activeLoadIdRef.current !== target.id) return
            setContext(ctx)
            setTrack(ctx.track)
            setVideoTargetId((prev) => prev ?? ctx.videoCounterpartId)
          })
          .catch(() => undefined)

        if (audioRef.current) {
          await startSabrAudio(target.id, startAtSeconds)
        }
      } finally {
        if (activeLoadIdRef.current === target.id) {
          setLoading(false)
        }
      }
    },
    [cleanupAudioSabr, profileId, startSabrAudio]
  )

  useEffect(() => {
    const el = audioRef.current
    if (el) el.playbackRate = playbackRate
  }, [playbackRate, track.id])

  useEffect(() => {
    if (!sleepEndAt) return
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((sleepEndAt - Date.now()) / 1000))
      setSleepRemainingSec(remaining)
      if (remaining === 0) {
        audioRef.current?.pause()
        setSleepEndAt(null)
        setSleepRemainingSec(null)
        onNotify?.('Sleep timer paused playback')
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [onNotify, sleepEndAt])

  const syncedLines = useMemo(
    () => context?.lyricsData?.syncedLines ?? [],
    [context?.lyricsData?.syncedLines]
  )

  const activeLyricIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1
    const posMs = currentTime * 1000 + 200
    let active = -1
    for (let i = 0; i < syncedLines.length; i += 1) {
      if ((syncedLines[i]?.timeMs ?? Number.MAX_SAFE_INTEGER) <= posMs) active = i
      else break
    }
    return active
  }, [currentTime, syncedLines])

  useEffect(() => {
    const container = lyricsScrollRef.current
    const lineEl = activeLyricRef.current
    if (activeTab !== 'lyrics' || activeLyricIndex < 0 || !container || !lineEl) return
    const targetTop = lineEl.offsetTop - container.clientHeight * 0.4 + lineEl.clientHeight / 2
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' })
  }, [activeLyricIndex, activeTab])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSong(initialTrack)
    }, 0)
    return () => {
      clearTimeout(timer)
      activeLoadIdRef.current = ''
      cleanupAudioSabr()
    }
  }, [cleanupAudioSabr, initialTrack, loadSong])

  const switchToMode = async (nextMode: 'song' | 'video'): Promise<void> => {
    if (nextMode === mode) return
    if (nextMode === 'song') {
      const resumeAt = modeSwitchTimeRef.current
      setMode('song')
      requestAnimationFrame(() => {
        if (!sabrHandleRef.current) {
          void loadSong(track, resumeAt)
        } else if (audioRef.current) {
          if (resumeAt > 0 && Number.isFinite(audioRef.current.duration)) {
            audioRef.current.currentTime = Math.min(audioRef.current.duration, resumeAt)
          }
          void audioRef.current.play().catch(() => undefined)
        }
      })
      return
    }

    // Switching to Video mode: capture exact song position, tear down audio SABR session cleanly,
    // and start the video counterpart right where the song left off.
    const resumeAt = audioRef.current?.currentTime ?? currentTime ?? 0
    modeSwitchTimeRef.current = resumeAt
    setVideoStartSeconds(resumeAt)
    audioRef.current?.pause()
    cleanupAudioSabr()
    setSwitchingVideo(true)
    try {
      const resolvedId =
        videoTargetId ??
        (await window.tubio.resolveMusicVideo(
          profileId,
          track.title,
          track.artistName,
          track.id
        ))
      setVideoTargetId(resolvedId)
      setMode('video')
    } finally {
      setSwitchingVideo(false)
    }
  }

  const autoUpNext = useMemo(() => {
    const base = context?.upNext.length ? context.upNext : queue
    return base.filter((item) => !queuedIds.has(item.id))
  }, [context, queue, queuedIds])
  const allUpNext = useMemo(() => [...queuedTracks, ...autoUpNext], [autoUpNext, queuedTracks])
  const currentIdx = autoUpNext.findIndex((item) => item.id === track.id)

  const playNext = (endedNaturally = false): void => {
    if (endedNaturally && sleepEndOfTrack) {
      setSleepEndOfTrack(false)
      audioRef.current?.pause()
      onNotify?.('Sleep timer paused at end of track')
      return
    }
    if (endedNaturally && repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0
      void audioRef.current.play()
      return
    }
    const nextQueued = shiftQueue()
    if (nextQueued) {
      setMode('song')
      void loadSong(nextQueued)
      return
    }
    if (shuffleOn && autoUpNext.length > 1) {
      const candidates = autoUpNext.filter((item) => item.id !== track.id)
      const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? autoUpNext[0]
      if (pick) {
        setMode('song')
        void loadSong(pick)
        return
      }
    }
    const isAtEnd = currentIdx >= 0 && currentIdx + 1 >= autoUpNext.length
    if (endedNaturally && isAtEnd && repeatMode === 'off') {
      return
    }
    const next =
      currentIdx >= 0 && currentIdx + 1 < autoUpNext.length
        ? autoUpNext[currentIdx + 1]
        : autoUpNext[0]
    if (next) {
      setMode('song')
      void loadSong(next)
    }
  }

  const handleToggleLike = async (): Promise<void> => {
    const next = !liked
    setLiked(next)
    try {
      await window.tubio.rateMusicTrack(profileId, track.id, next ? 'like' : 'none')
      onNotify?.(next ? 'Added to Liked Songs' : 'Removed like')
    } catch (err) {
      setLiked(!next)
      onNotify?.(err instanceof Error ? err.message : 'Sign in with Google to like songs.')
    }
  }

  const handleStartRadioFromCurrent = async (): Promise<void> => {
    try {
      const radioTracks = await window.tubio.getMusicRadio(profileId, track.id)
      setContext((prev) =>
        prev
          ? { ...prev, upNext: radioTracks.filter((r) => r.id !== track.id) }
          : prev
      )
      setActiveTab('upnext')
      onNotify?.(`Started radio from "${track.title}"`)
    } catch {
      onNotify?.('Unable to load radio mix right now.')
    }
  }

  const playPrev = (): void => {
    if (audioRef.current && audioRef.current.currentTime > 4) {
      audioRef.current.currentTime = 0
      return
    }
    const prev =
      currentIdx > 0 ? autoUpNext[currentIdx - 1] : autoUpNext[autoUpNext.length - 1]
    if (prev) {
      setMode('song')
      void loadSong(prev)
    }
  }

  const togglePlay = (): void => {
    const el = audioRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  // Remote: Back closes a menu, then the player; the media keys drive the song player.
  const tvActionsRef = useRef({ togglePlay, playPrev, playNext, onBack, activePopover, setActivePopover })
  // Runs after every render on purpose: it only stores the latest callbacks for the remote handlers below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    tvActionsRef.current = { togglePlay, playPrev, playNext, onBack, activePopover, setActivePopover }
  })
  useEffect(() => {
    if (!IS_TV || isPip || mode !== 'song') return undefined
    // Start on play/pause so OK pauses straight away.
    const initial = setTimeout(() => focusTvDefault(), 0)
    const offBack = pushTvBackHandler(() => {
      if (document.querySelector('dialog[open]')) return false
      const a = tvActionsRef.current
      if (a.activePopover) a.setActivePopover(null)
      else a.onBack()
      return true
    })
    const offMedia = onTvMediaKey((key) => {
      const a = tvActionsRef.current
      const el = audioRef.current
      if (key === 'playpause') a.togglePlay()
      else if (key === 'play') void el?.play().catch(() => undefined)
      else if (key === 'pause' || key === 'stop') el?.pause()
      else if (key === 'next') a.playNext(false)
      else if (key === 'previous') a.playPrev()
      else if (el && Number.isFinite(el.duration)) {
        el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + (key === 'forward' ? 10 : -10)))
      }
    })
    return () => {
      clearTimeout(initial)
      offBack()
      offMedia()
      setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) focusTvDefault()
      }, 60)
    }
  }, [isPip, mode])

  useMediaSession({
    enabled: mode === 'song',
    title: track.title,
    artist: track.artistName || track.subtitle,
    album: track.albumTitle ?? '',
    artworkUrl: track.thumbnailUrl,
    playing,
    durationSeconds: duration,
    currentTimeSeconds: Math.floor(currentTime),
    playbackRate,
    onPlay: () => {
      void audioRef.current?.play().catch(() => undefined)
    },
    onPause: () => {
      audioRef.current?.pause()
    },
    onPreviousTrack: playPrev,
    onNextTrack: () => playNext(false),
    onSeekTo: (seconds) => {
      const el = audioRef.current
      if (el && Number.isFinite(el.duration)) {
        el.currentTime = Math.max(0, Math.min(el.duration, seconds))
      }
    },
    onSeekBy: (delta) => {
      const el = audioRef.current
      if (el && Number.isFinite(el.duration)) {
        el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + delta))
      }
    }
  })

  if (mode === 'video' && videoTargetId) {
    return (
      <div className={isPip ? '' : 'music-video-wrap'}>
        {!isPip && (
          <div
            className={`music-mode-switcher-floating ${
              platformInfo.platform === 'darwin' ? 'music-mode-switcher-floating--mac' : ''
            }`}
          >
            <div className="music-mode-capsule glass-surface" role="tablist" aria-label="Playback mode">
              <button
                type="button"
                role="tab"
                aria-selected={false}
                className="music-mode-pill"
                onClick={() => void switchToMode('song')}
              >
                Song
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={true}
                className="music-mode-pill music-mode-pill--active"
              >
                Video
              </button>
            </div>
          </div>
        )}

        <PlayerView
          profileId={profileId}
          video={{
            id: videoTargetId,
            title: track.title,
            channelName: track.artistName,
            channelId: track.artistId ?? null,
            publishedText: null,
            thumbnailUrl: track.thumbnailUrl
          }}
          platformInfo={platformInfo}
          isPip={isPip}
          queue={queuedTracks.map(musicItemToVideo)}
          initialStartSeconds={videoStartSeconds}
          qualityCeiling={IS_TV ? 1080 : undefined}
          onPlaybackTimeChange={(sec) => {
            modeSwitchTimeRef.current = sec
          }}
          onBack={onBack}
          onOpenSearchInPip={onOpenSearchInPip}
          onExpandFromPip={onExpandFromPip}
          onOpenChannel={onOpenArtist}
          onSaveToPlaylist={onSaveToPlaylist}
          onDownloadVideo={onDownload}
          onSelectVideo={(v) => {
            modeSwitchTimeRef.current = 0
            setVideoStartSeconds(undefined)
            setTrack(videoToMusicItem(v))
            setVideoTargetId(v.id)
          }}
          onAddToQueue={addVideoToQueue}
          onRemoveFromQueue={removeFromQueue}
          onClearQueue={clearQueue}
          onPlayFromQueue={(v) => {
            modeSwitchTimeRef.current = 0
            setVideoStartSeconds(undefined)
            removeFromQueue(v.id)
            setTrack(videoToMusicItem(v))
            setVideoTargetId(v.id)
          }}
          onPlayNextFromQueue={() => {
            const next = shiftQueue()
            if (!next) return
            modeSwitchTimeRef.current = 0
            setVideoStartSeconds(undefined)
            setTrack(next)
            setVideoTargetId(next.id)
          }}
        />
      </div>
    )
  }

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div
      className={
        isPip ? 'music-player-pip glass-surface' : 'music-player music-player--full view-fade'
      }
      onClick={isPip ? () => onExpandFromPip?.() : undefined}
    >
      {!isPip && (
        <div className="music-player-backdrop" aria-hidden="true">
          <img src={track.thumbnailUrl} alt="" className="music-player-bg" />
          <div className="music-player-ambient-glow" />
          <div className="music-player-scrim" />
        </div>
      )}

      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => playNext(true)}
        onTimeUpdate={(e) => {
          const sec = e.currentTarget.currentTime
          setCurrentTime(sec)
          if (
            sec >= 8 &&
            playRecordedRef.current.trackId === track.id &&
            !playRecordedRef.current.recorded
          ) {
            playRecordedRef.current.recorded = true
            void window.tubio
              .recordMusicPlay(profileId, track, Math.round(duration || sec))
              .catch(() => undefined)
          }
        }}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration)
          }
        }}
      />

      {isPip ? (
        <div className="music-pip-inner">
          <img src={track.thumbnailUrl} alt="" className="music-pip-art" />
          <div className="music-pip-meta">
            <span className="music-pip-title">{track.title}</span>
            <span className="music-pip-sub">
              {queuedTracks.length > 0
                ? `${track.artistName} · Queue ${queuedTracks.length}`
                : track.artistName}
            </span>
          </div>
          <div className="music-pip-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="music-pip-btn"
              aria-label="Previous track"
              onClick={playPrev}
            >
              <SkipBack size={13} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="music-pip-btn"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={togglePlay}
            >
              {playing ? (
                <Pause size={14} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={14} fill="currentColor" strokeWidth={0} />
              )}
            </button>
            <button
              type="button"
              className="music-pip-btn"
              aria-label="Next track"
              onClick={() => playNext(false)}
            >
              <SkipForward size={14} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="music-pip-btn"
              aria-label="Expand music player"
              onClick={() => onExpandFromPip?.()}
            >
              <Maximize2 size={14} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="music-pip-btn"
              aria-label="Close music player"
              onClick={onBack}
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
          <div className="music-pip-progress">
            <div className="music-pip-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      ) : (
        <>
          <header className={`music-player-header ${platformInfo.platform === 'darwin' ? 'music-player-header--mac' : ''}`}>
            <div className="player-top-left">
              <button type="button" className="player-back-pill glass-surface" onClick={onBack}>
                <ArrowLeft size={16} strokeWidth={2} />
                <span>Back</span>
              </button>

              <button
                type="button"
                className="player-back-pill glass-surface"
                onClick={() => onOpenSearchInPip?.()}
                aria-label="Search videos"
              >
                <Search size={15} strokeWidth={2} />
                <span>Search</span>
              </button>
            </div>

        <div className="music-mode-capsule glass-surface" role="tablist" aria-label="Playback mode">
          <button
            type="button"
            role="tab"
            aria-selected={true}
            className="music-mode-pill music-mode-pill--active"
          >
            Song
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="music-mode-pill"
            disabled={switchingVideo}
            onClick={() => void switchToMode('video')}
          >
            {switchingVideo ? 'Loading…' : 'Video'}
          </button>
        </div>

        <div className="music-header-right-actions">
          <button
            type="button"
            className={`hero-circle-btn glass-surface ${liked ? 'music-btn--liked' : ''}`}
            aria-label={liked ? 'Remove like' : 'Like song'}
            title={liked ? 'Liked' : 'Like song'}
            onClick={() => void handleToggleLike()}
          >
            <Heart size={16} strokeWidth={2} fill={liked ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            className="hero-circle-btn glass-surface"
            aria-label="Start radio"
            title="Start radio mix"
            onClick={() => void handleStartRadioFromCurrent()}
          >
            <Radio size={16} strokeWidth={2} />
          </button>

          {onSaveToPlaylist && (
            <button
              type="button"
              className="hero-circle-btn glass-surface"
              aria-label="Save to playlist"
              title="Save to playlist"
              onClick={() => onSaveToPlaylist(musicItemToVideo(track))}
            >
              <BookmarkPlus size={16} strokeWidth={2} />
            </button>
          )}

          {onDownload && (
            <button
              type="button"
              className="hero-circle-btn glass-surface"
              aria-label="Download audio"
              title="Download Audio & Album Cover"
              onClick={() => onDownload({ ...musicItemToVideo(track), downloadKind: 'music' })}
            >
              <Download size={16} strokeWidth={2} />
            </button>
          )}
        </div>
      </header>

      <div className="music-player-body">
        <div className="music-player-left">
          <div className={`music-cover-frame ${playing ? 'music-cover-frame--playing' : ''}`}>
            <img src={track.thumbnailUrl} alt={track.title} className="music-cover-img" />
            {loading && (
              <div className="music-cover-loading">
                <LoaderCircle size={28} className="music-spin" />
              </div>
            )}
          </div>

          <div className="music-song-meta">
            <h1 className="music-song-title">{track.title}</h1>
            {onOpenArtist && track.artistId ? (
              <button
                type="button"
                className="music-song-artist music-song-artist--link"
                onClick={() => onOpenArtist(track.artistId!)}
              >
                {track.subtitle}
              </button>
            ) : (
              <p className="music-song-artist">{track.subtitle}</p>
            )}
          </div>

          <div
            className="music-progress-track"
            onClick={(e) => {
              const el = audioRef.current
              if (!el || duration <= 0) return
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
              el.currentTime = ratio * duration
            }}
          >
            <div className="music-progress-fill" style={{ width: `${progress}%` }} />
          </div>

          <div className="music-time-row">
            <span>{formatClock(currentTime)}</span>
            <span>-{formatClock(Math.max(0, duration - currentTime))}</span>
          </div>

          <div className="music-transport-row">
            <button
              type="button"
              className={`music-transport-btn ${shuffleOn ? 'music-transport-btn--active' : ''}`}
              aria-label="Shuffle"
              title="Shuffle"
              onClick={() => setShuffleOn((v) => !v)}
            >
              <Shuffle size={17} />
            </button>

            <button
              type="button"
              className="music-transport-btn"
              aria-label="Previous track"
              onClick={playPrev}
            >
              <SkipBack size={21} fill="currentColor" strokeWidth={0} />
            </button>

            <button
              type="button"
              className="music-play-circle"
              data-tv-autofocus="true"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={togglePlay}
            >
              {playing ? (
                <Pause size={22} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={22} fill="currentColor" strokeWidth={0} />
              )}
            </button>

            <button
              type="button"
              className="music-transport-btn"
              aria-label="Next track"
              onClick={() => playNext(false)}
            >
              <SkipForward size={21} fill="currentColor" strokeWidth={0} />
            </button>

            <button
              type="button"
              className={`music-transport-btn ${
                repeatMode !== 'off' ? 'music-transport-btn--active' : ''
              }`}
              aria-label={`Repeat: ${repeatMode}`}
              title={`Repeat (${repeatMode})`}
              onClick={() =>
                setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
              }
            >
              {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>

          <div className="music-utility-row">
            <button
              type="button"
              className="music-utility-btn"
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => {
                if (audioRef.current) {
                  audioRef.current.muted = !audioRef.current.muted
                  setMuted(audioRef.current.muted)
                }
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <div className="music-popover-anchor">
              <button
                type="button"
                className={`music-utility-btn ${
                  playbackRate !== 1 ? 'music-utility-btn--lit' : ''
                }`}
                aria-label="Playback speed"
                onClick={() => setActivePopover((p) => (p === 'speed' ? null : 'speed'))}
              >
                <Gauge size={15} />
                <span>{playbackRate}x</span>
              </button>

              {activePopover === 'speed' && (
                <div className="music-popover glass-surface" role="menu">
                  {MUSIC_SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className={`player-popover-row ${
                        Math.abs(playbackRate - rate) < 0.01 ? 'player-popover-row--active' : ''
                      }`}
                      onClick={() => {
                        setPlaybackRate(rate)
                        if (audioRef.current) audioRef.current.playbackRate = rate
                        setActivePopover(null)
                      }}
                    >
                      <span>{rate}x</span>
                      {Math.abs(playbackRate - rate) < 0.01 && <Check size={14} />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="music-popover-anchor">
              <button
                type="button"
                className={`music-utility-btn ${
                  sleepEndAt || sleepEndOfTrack ? 'music-utility-btn--lit' : ''
                }`}
                aria-label="Sleep timer"
                onClick={() => setActivePopover((p) => (p === 'sleep' ? null : 'sleep'))}
              >
                <Moon size={15} />
                <span>
                  {sleepRemainingSec !== null
                    ? formatClock(sleepRemainingSec)
                    : sleepEndOfTrack
                      ? 'Track end'
                      : 'Sleep'}
                </span>
              </button>

              {activePopover === 'sleep' && (
                <div className="music-popover glass-surface" role="menu">
                  <button
                    type="button"
                    className="player-popover-row"
                    onClick={() => {
                      setSleepEndAt(null)
                      setSleepRemainingSec(null)
                      setSleepEndOfTrack(false)
                      setActivePopover(null)
                    }}
                  >
                    <span>Off</span>
                    {!sleepEndAt && !sleepEndOfTrack && <Check size={14} />}
                  </button>
                  {SLEEP_PRESETS_MIN.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      className="player-popover-row"
                      onClick={() => {
                        setSleepEndOfTrack(false)
                        setSleepEndAt(Date.now() + mins * 60_000)
                        setSleepRemainingSec(mins * 60)
                        setActivePopover(null)
                      }}
                    >
                      <span>{mins} min</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="player-popover-row"
                    onClick={() => {
                      setSleepEndAt(null)
                      setSleepRemainingSec(null)
                      setSleepEndOfTrack(true)
                      setActivePopover(null)
                    }}
                  >
                    <span>End of track</span>
                    {sleepEndOfTrack && <Check size={14} />}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          className={`music-player-right ${
            activeTab === 'lyrics' ? 'music-player-right--lyrics' : 'glass-surface'
          }`}
        >
          <div
            className={`music-right-tabs ${
              activeTab === 'lyrics' ? 'glass-surface music-right-tabs--floating' : ''
            }`}
          >
            <button
              type="button"
              className={`music-right-tab ${activeTab === 'upnext' ? 'music-right-tab--active' : ''}`}
              onClick={() => setActiveTab('upnext')}
            >
              Up Next
            </button>
            <button
              type="button"
              className={`music-right-tab ${activeTab === 'lyrics' ? 'music-right-tab--active' : ''}`}
              onClick={() => setActiveTab('lyrics')}
            >
              Lyrics{syncedLines.length > 0 ? ' · Synced' : ''}
            </button>
          </div>

          <div
            ref={lyricsScrollRef}
            className={`music-right-scroll calm-scroll ${
              activeTab === 'lyrics' ? 'music-right-scroll--lyrics' : ''
            }`}
          >
            {activeTab === 'lyrics' ? (
              syncedLines.length > 0 ? (
                <div className="music-synced-lyrics">
                  {syncedLines.map((line, idx) => {
                    const isActive = idx === activeLyricIndex
                    const isPast = idx < activeLyricIndex
                    const dist =
                      activeLyricIndex < 0 ? 1 : Math.min(3, Math.abs(idx - activeLyricIndex))
                    return (
                      <button
                        key={`${line.timeMs}-${idx}`}
                        ref={isActive ? activeLyricRef : undefined}
                        type="button"
                        data-dist={dist}
                        className={`music-lyric-line ${
                          isActive
                            ? 'music-lyric-line--active'
                            : isPast
                              ? 'music-lyric-line--past'
                              : ''
                        }`}
                        onClick={() => {
                          if (audioRef.current) {
                            audioRef.current.currentTime = line.timeMs / 1000
                            if (audioRef.current.paused) void audioRef.current.play()
                          }
                        }}
                      >
                        {line.text}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <pre className="music-lyrics-text">
                  {context?.lyrics || 'No lyrics available for this track.'}
                </pre>
              )
            ) : (
              <div className="music-queue-list">
                {allUpNext.map((item, idx) => {
                  const isUserQueued = queuedIds.has(item.id)
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      className={`music-queue-row-wrap ${item.id === track.id ? 'music-queue-row--active' : ''}`}
                    >
                      <button
                        type="button"
                        className="music-queue-row"
                        onClick={() => {
                          if (isUserQueued) removeFromQueue(item.id)
                          void loadSong(item)
                        }}
                      >
                        <img src={item.thumbnailUrl} alt="" className="music-queue-thumb" />
                        <div className="music-queue-meta">
                          <span className="music-queue-title">{item.title}</span>
                          <span className="music-queue-sub">
                            {isUserQueued ? `Queued · ${item.subtitle}` : item.subtitle}
                          </span>
                        </div>
                      </button>
                      {isUserQueued && (
                        <button
                          type="button"
                          className="music-queue-remove-btn"
                          aria-label={`Remove ${item.title} from queue`}
                          onClick={() => removeFromQueue(item.id)}
                        >
                          <X size={14} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  )
}

export function videoToMusicItem(v: VideoCardItem): MusicItem {
  return {
    id: v.id,
    kind: 'video',
    title: v.title,
    subtitle: v.channelName,
    artistName: v.channelName,
    thumbnailUrl: v.thumbnailUrl,
    durationSeconds: v.durationSeconds
  }
}

function musicItemToVideo(m: MusicItem): VideoCardItem {
  return {
    id: m.id,
    title: m.title,
    channelName: m.artistName || m.subtitle,
    publishedText: null,
    thumbnailUrl: m.thumbnailUrl,
    durationSeconds: m.durationSeconds
  }
}
