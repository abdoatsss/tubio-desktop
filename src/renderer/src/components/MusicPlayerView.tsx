import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  LoaderCircle,
  Maximize2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type { MusicItem, MusicTrackContext, PlatformInfo, VideoCardItem } from '@shared/types'
import { attachSabrPlayback, type SabrSessionHandle } from '../player/sabrPlayback'
import { formatClock } from '../utils/formatClock'
import { PlayerView } from './PlayerView'
import './MusicPlayerView.css'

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
  onDownload: (video: VideoCardItem) => void
  onAddVideoToQueue?: (video: VideoCardItem) => void
  onRemoveFromUserQueue?: (videoId: string) => void
  onClearUserQueue?: () => void
  onShiftUserQueue?: () => void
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
  onDownload,
  onAddVideoToQueue,
  onRemoveFromUserQueue,
  onClearUserQueue,
  onShiftUserQueue
}: MusicPlayerViewProps): React.JSX.Element {
  const audioRef = useRef<HTMLAudioElement>(null)
  const sabrHandleRef = useRef<SabrSessionHandle | null>(null)
  const activeLoadIdRef = useRef<string>('')
  const sabrAttemptedRef = useRef<boolean>(false)
  const [mode, setMode] = useState<'song' | 'video'>(initialMode)
  const [track, setTrack] = useState<MusicItem>(initialTrack)
  const [context, setContext] = useState<MusicTrackContext | null>(null)
  const [videoTargetId, setVideoTargetId] = useState<string | null>(
    initialMode === 'video' ? initialTrack.id : null
  )
  const [loading, setLoading] = useState(true)
  const [switchingVideo, setSwitchingVideo] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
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

  const startSabrAudioFallback = useCallback(
    async (videoId: string) => {
      const el = audioRef.current
      if (!el || sabrAttemptedRef.current) return
      sabrAttemptedRef.current = true
      cleanupAudioSabr()
      el.removeAttribute('src')
      try {
        const handle = await attachSabrPlayback({
          mediaElement: el,
          profileId,
          videoId,
          maxHeight: 0,
          isDisposed: () => activeLoadIdRef.current !== videoId
        })
        if (handle && activeLoadIdRef.current === videoId) {
          sabrHandleRef.current = handle
        }
      } catch {
        // Leave current error UI non-fatal
      }
    },
    [cleanupAudioSabr, profileId]
  )

  const loadSong = useCallback(
    async (target: MusicItem) => {
      activeLoadIdRef.current = target.id
      sabrAttemptedRef.current = false
      cleanupAudioSabr()
      setLoading(true)
      try {
        // Direct audio URLs from the ANDROID_VR client are now rejected by googlevideo
        // ("Format error"), which left songs silent. Always stream through SABR, and start it
        // in parallel with the lyrics / up-next metadata so sound begins right away.
        const audio = audioRef.current ? startSabrAudioFallback(target.id) : Promise.resolve()
        const ctx = await window.tubio.loadMusicTrack(profileId, target)
        if (activeLoadIdRef.current !== target.id) return
        setContext(ctx)
        setTrack(ctx.track)
        setVideoTargetId(ctx.videoCounterpartId)
        await audio
      } finally {
        if (activeLoadIdRef.current === target.id) {
          setLoading(false)
        }
      }
    },
    [cleanupAudioSabr, profileId, startSabrAudioFallback]
  )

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
      setMode('song')
      if (!sabrHandleRef.current) {
        await loadSong(track)
      } else if (audioRef.current) {
        await audioRef.current.play().catch(() => undefined)
      }
      return
    }

    // Switching to Video mode: pause audio and resolve video counterpart if needed
    audioRef.current?.pause()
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

  const playNext = (): void => {
    const nextQueued = shiftQueue()
    if (nextQueued) {
      setMode('song')
      void loadSong(nextQueued)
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

  if (mode === 'video' && videoTargetId) {
    return (
      <div className={isPip ? '' : 'music-video-wrap'}>
        {!isPip && (
          <div className="music-mode-switcher-floating">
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
            publishedText: null,
            thumbnailUrl: track.thumbnailUrl
          }}
          platformInfo={platformInfo}
          isPip={isPip}
          queue={queuedTracks.map(musicItemToVideo)}
          onBack={onBack}
          onOpenSearchInPip={onOpenSearchInPip}
          onExpandFromPip={onExpandFromPip}
          onDownloadVideo={(v) => onDownload(v)}
          onSelectVideo={(v) => {
            setTrack(videoToMusicItem(v))
            setVideoTargetId(v.id)
          }}
          onAddToQueue={addVideoToQueue}
          onRemoveFromQueue={removeFromQueue}
          onClearQueue={clearQueue}
          onPlayFromQueue={(v) => {
            removeFromQueue(v.id)
            setTrack(videoToMusicItem(v))
            setVideoTargetId(v.id)
          }}
          onPlayNextFromQueue={() => {
            const next = shiftQueue()
            if (!next) return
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
        <>
          <img src={track.thumbnailUrl} alt="" className="music-player-bg" aria-hidden="true" />
          <div className="music-player-scrim" aria-hidden="true" />
        </>
      )}

      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={playNext}
        onError={() => {
          if (track.id && !sabrAttemptedRef.current) {
            void startSabrAudioFallback(track.id)
          }
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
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
              onClick={playNext}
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

        <button
          type="button"
          className="hero-circle-btn glass-surface"
          aria-label="Download audio"
          onClick={() =>
            onDownload({
              id: track.id,
              title: track.title,
              channelName: track.artistName,
              publishedText: null,
              thumbnailUrl: track.thumbnailUrl
            })
          }
        >
          <Download size={16} strokeWidth={2} />
        </button>
      </header>

      <div className="music-player-body">
        <div className="music-player-left">
          <div className="music-cover-frame">
            <img src={track.thumbnailUrl} alt={track.title} className="music-cover-img" />
            {loading && (
              <div className="music-cover-loading">
                <LoaderCircle size={28} className="music-spin" />
              </div>
            )}
          </div>

          <div className="music-song-meta">
            <h1 className="music-song-title">{track.title}</h1>
            <p className="music-song-artist">{track.subtitle}</p>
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
              className="music-transport-btn"
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => {
                if (audioRef.current) {
                  audioRef.current.muted = !audioRef.current.muted
                  setMuted(audioRef.current.muted)
                }
              }}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>

            <button
              type="button"
              className="music-transport-btn"
              aria-label="Previous track"
              onClick={playPrev}
            >
              <SkipBack size={22} fill="currentColor" strokeWidth={0} />
            </button>

            <button
              type="button"
              className="music-play-circle"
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
              onClick={playNext}
            >
              <SkipForward size={22} fill="currentColor" strokeWidth={0} />
            </button>

            <span className="music-transport-spacer" />
          </div>
        </div>

        <div className="music-player-right glass-surface">
          <div className="music-right-tabs">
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
              Lyrics
            </button>
          </div>

          <div className="music-right-scroll calm-scroll">
            {activeTab === 'lyrics' ? (
              <pre className="music-lyrics-text">
                {context?.lyrics || 'No lyrics available for this track.'}
              </pre>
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
