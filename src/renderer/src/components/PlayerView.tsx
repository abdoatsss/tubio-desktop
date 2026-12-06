import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  AudioLines,
  BookmarkPlus,
  Captions,
  Check,
  Download,
  Gauge,
  ListPlus,
  LoaderCircle,
  Maximize,
  Maximize2,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type shaka from 'shaka-player/dist/shaka-player.compiled'
import {
  buildPlayerAudioTrackOptions,
  type PlayerAudioTrackOption
} from '@shared/audioTracks'
import type {
  PlatformInfo,
  PlayerLoadResult,
  PlayerSubtitleTrack,
  VideoCardItem
} from '@shared/types'
import { botguardService } from '../player/BotguardService'
import { attachSabrPlayback, type SabrSessionHandle } from '../player/sabrPlayback'
import { formatClock } from '../utils/formatClock'
import { useMediaSession } from '../utils/mediaSession'
import { IS_TV, focusTvDefault, focusTvElement, onTvMediaKey, pushTvKeyOwner } from '../utils/tvNavigation'
import './PlayerView.css'

type ActivePopover = 'audio' | 'subtitles' | 'speed' | 'quality' | null
type BottomTab = 'info' | 'chapters' | 'upnext' | 'queue' | null

interface QualityOption {
  id: string
  label: string
  height: number | null
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

interface PlayerViewProps {
  profileId: string
  video: VideoCardItem
  platformInfo: PlatformInfo
  isPip?: boolean
  queue?: VideoCardItem[]
  initialStartSeconds?: number
  /** Highest resolution to play (TV: the quality setting). Default: no limit. */
  qualityCeiling?: number
  onPlaybackTimeChange?: (seconds: number) => void
  onBack: () => void
  onOpenSearchInPip?: () => void
  onExpandFromPip?: () => void
  onDownloadVideo?: (video: VideoCardItem) => void
  onSaveToPlaylist?: (video: VideoCardItem) => void
  onOpenChannel?: (channelId: string) => void
  onSelectVideo?: (video: VideoCardItem) => void
  onAddToQueue?: (video: VideoCardItem) => void
  onRemoveFromQueue?: (videoId: string) => void
  onClearQueue?: () => void
  onPlayFromQueue?: (video: VideoCardItem) => void
  onPlayNextFromQueue?: () => void
}

export function PlayerView({
  profileId,
  video,
  platformInfo,
  isPip = false,
  queue = [],
  initialStartSeconds,
  qualityCeiling,
  onPlaybackTimeChange,
  onBack,
  onOpenSearchInPip,
  onExpandFromPip,
  onDownloadVideo,
  onSaveToPlaylist,
  onOpenChannel,
  onSelectVideo,
  onAddToQueue,
  onRemoveFromQueue,
  onClearQueue,
  onPlayFromQueue,
  onPlayNextFromQueue
}: PlayerViewProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skippedRef = useRef(new Set<string>())

  const playerRef = useRef<shaka.Player | null>(null)
  const sabrHandleRef = useRef<SabrSessionHandle | null>(null)
  const onPlaybackTimeChangeRef = useRef(onPlaybackTimeChange)
  useEffect(() => {
    onPlaybackTimeChangeRef.current = onPlaybackTimeChange
  }, [onPlaybackTimeChange])

  const [meta, setMeta] = useState<PlayerLoadResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(video.durationSeconds ?? 0)
  const [bufferedEnd, setBufferedEnd] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [activePopover, setActivePopover] = useState<ActivePopover>(null)
  const [activeTab, setActiveTab] = useState<BottomTab>(null)
  const [selectedSubtitle, setSelectedSubtitle] = useState<string | null>(null)
  const [selectedQuality, setSelectedQuality] = useState<string>('auto')
  const [availableQualities, setAvailableQualities] = useState<QualityOption[]>([
    { id: 'auto', label: 'Auto', height: null }
  ])
  const [availableAudioTracks, setAvailableAudioTracks] = useState<
    PlayerAudioTrackOption<shaka.extern.AudioTrack>[]
  >([])
  const [sponsorNotice, setSponsorNotice] = useState<string | null>(null)
  const [localQueue, setLocalQueue] = useState<VideoCardItem[]>([])

  const effectiveQueue = onAddToQueue ? queue : localQueue
  const queuedIds = useMemo(() => new Set(effectiveQueue.map((q) => q.id)), [effectiveQueue])

  const openSearchInPip = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined)
    }
    onOpenSearchInPip?.()
  }, [onOpenSearchInPip])

  const handleAddToQueue = useCallback(
    (item: VideoCardItem) => {
      if (onAddToQueue) {
        onAddToQueue(item)
        return
      }
      setLocalQueue((prev) => (prev.some((q) => q.id === item.id) ? prev : [...prev, item]))
    },
    [onAddToQueue]
  )

  const handleRemoveFromQueue = useCallback(
    (videoId: string) => {
      if (onRemoveFromQueue) {
        onRemoveFromQueue(videoId)
        return
      }
      setLocalQueue((prev) => prev.filter((q) => q.id !== videoId))
    },
    [onRemoveFromQueue]
  )

  const handleClearQueue = useCallback(() => {
    if (onClearQueue) {
      onClearQueue()
      return
    }
    setLocalQueue([])
  }, [onClearQueue])

  const handlePlayFromQueue = useCallback(
    (item: VideoCardItem) => {
      if (onPlayFromQueue) {
        onPlayFromQueue(item)
        return
      }
      setLocalQueue((prev) => prev.filter((q) => q.id !== item.id))
      onSelectVideo?.(item)
    },
    [onPlayFromQueue, onSelectVideo]
  )

  const handlePlayNextFromQueue = useCallback(() => {
    if (onPlayNextFromQueue) {
      onPlayNextFromQueue()
      return
    }
    const [next, ...rest] = localQueue
    if (!next) return
    setLocalQueue(rest)
    onSelectVideo?.(next)
  }, [localQueue, onPlayNextFromQueue, onSelectVideo])

  const showControlsTemporarily = useCallback(() => {
    setControlsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false)
    }, 3000)
  }, [])

  useEffect(() => {
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false)
    }, 3000)
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!video.localMediaUrl) {
      void botguardService.init()
    }
  }, [video.localMediaUrl])

  // Persist watch progress every 5s and on unmount
  useEffect(() => {
    const persist = (): void => {
      const el = videoRef.current
      if (!el || !Number.isFinite(el.currentTime) || el.currentTime < 2) return
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration
      void window.tubio.saveWatchProgress({
        profileId,
        videoId: video.id,
        title: meta?.title ?? video.title,
        channelName: meta?.channelName ?? video.channelName,
        thumbnailUrl: video.thumbnailUrl,
        positionSeconds: el.currentTime,
        durationSeconds: dur
      })
    }
    const timer = setInterval(persist, 5000)
    return () => {
      clearInterval(timer)
      persist()
    }
  }, [duration, meta?.channelName, meta?.title, profileId, video.channelName, video.id, video.thumbnailUrl, video.title])

  useEffect(() => {
    let disposed = false
    const videoEl = videoRef.current
    if (!videoEl) return
    skippedRef.current.clear()

    // Offline local file playback via tubio-media://
    if (video.localMediaUrl) {
      videoEl.src = video.localMediaUrl
      const onCanPlay = (): void => {
        if (disposed) return
        if (
          initialStartSeconds &&
          initialStartSeconds > 0 &&
          Number.isFinite(videoEl.duration) &&
          videoEl.currentTime < 1
        ) {
          videoEl.currentTime = Math.min(videoEl.duration, initialStartSeconds)
        }
        setLoading(false)
        void videoEl.play().catch(() => undefined)
      }
      const onMediaErr = (): void => {
        if (!disposed) {
          setLoading(false)
          setError('Unable to play this downloaded file.')
        }
      }
      videoEl.addEventListener('canplay', onCanPlay, { once: true })
      videoEl.addEventListener('error', onMediaErr, { once: true })
      return () => {
        disposed = true
        videoEl.removeEventListener('canplay', onCanPlay)
        videoEl.removeEventListener('error', onMediaErr)
        videoEl.removeAttribute('src')
        videoEl.load()
      }
    }

    void (async () => {
      try {
        setLoading(true)
        setError(null)
        const handle = await attachSabrPlayback({
          mediaElement: videoEl,
          profileId,
          videoId: video.id,
          startSeconds: initialStartSeconds,
          ceilingHeight: qualityCeiling,
          onMeta: (data) => {
            setMeta(data)
            if (data.durationSeconds > 0) setDuration(data.durationSeconds)
          },
          onTracksChanged: (player) => {
            const tracks = player.getVariantTracks()
            const heights = Array.from(
              new Set(tracks.map((t) => t.height).filter((h): h is number => Boolean(h)))
            ).sort((a, b) => b - a)
            setAvailableQualities([
              { id: 'auto', label: 'Auto', height: null },
              ...heights.map((h) => ({ id: `${h}p`, label: `${h}p`, height: h }))
            ])
            setAvailableAudioTracks(buildPlayerAudioTrackOptions(player.getAudioTracks()))
          },
          onError: (msg) => setError(msg),
          isDisposed: () => disposed
        })
        if (!handle || disposed) return
        playerRef.current = handle.player
        sabrHandleRef.current = handle
        setLoading(false)
      } catch (err) {
        if (!disposed) {
          setLoading(false)
          setError(err instanceof Error ? err.message : 'Unable to play this video.')
        }
      }
    })()

    return () => {
      disposed = true
      sabrHandleRef.current?.dispose()
      sabrHandleRef.current = null
      playerRef.current = null
    }
  }, [initialStartSeconds, profileId, qualityCeiling, video.id, video.localMediaUrl])

  const togglePlay = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
    showControlsTemporarily()
  }, [showControlsTemporarily])

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const el = videoRef.current
      if (!el || !Number.isFinite(el.duration)) return
      el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + deltaSeconds))
      showControlsTemporarily()
    },
    [showControlsTemporarily]
  )

  useMediaSession({
    enabled: true,
    title: meta?.title ?? video.title,
    artist: meta?.channelName ?? video.channelName,
    artworkUrl: meta?.thumbnailUrl ?? video.thumbnailUrl,
    playing,
    durationSeconds: duration,
    currentTimeSeconds: Math.floor(currentTime),
    playbackRate,
    onPlay: () => {
      void videoRef.current?.play().catch(() => undefined)
    },
    onPause: () => {
      videoRef.current?.pause()
    },
    onNextTrack: effectiveQueue.length > 0 ? handlePlayNextFromQueue : undefined,
    onSeekTo: (seconds) => {
      const el = videoRef.current
      if (el && Number.isFinite(el.duration)) {
        el.currentTime = Math.max(0, Math.min(el.duration, seconds))
      }
    },
    onSeekBy: seekBy
  })

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (!document.fullscreenElement) void stage.requestFullscreen()
    else void document.exitFullscreen()
  }, [])

  const togglePiP = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (document.pictureInPictureElement) void document.exitPictureInPicture()
    else if (document.pictureInPictureEnabled) void el.requestPictureInPicture()
  }, [])

  const applySpeed = useCallback((rate: number) => {
    const el = videoRef.current
    if (!el) return
    el.playbackRate = rate
    setPlaybackRate(rate)
    setActivePopover(null)
  }, [])

  const applyQuality = useCallback((option: QualityOption) => {
    const player = playerRef.current
    if (!player) return
    if (option.height === null) {
      player.configure({ abr: { enabled: true } })
      setSelectedQuality('auto')
    } else {
      const variants = player.getVariantTracks().filter((t) => t.height === option.height)
      const activeAudio = player.getAudioTracks().find((a) => a.active)
      const matchingAudio = activeAudio
        ? variants.filter(
            (t) =>
              t.language === activeAudio.language &&
              (t.label ?? '') === (activeAudio.label ?? '')
          )
        : []
      const pool = matchingAudio.length > 0 ? matchingAudio : variants
      const matching = pool.sort((a, b) => (b.bandwidth ?? 0) - (a.bandwidth ?? 0))[0]
      if (matching) {
        player.configure({ abr: { enabled: false } })
        player.selectVariantTrack(matching, true)
        setSelectedQuality(option.id)
      }
    }
    setActivePopover(null)
  }, [])

  const applyAudioTrack = useCallback(
    (option: PlayerAudioTrackOption<shaka.extern.AudioTrack>) => {
      const player = playerRef.current
      if (!player) return
      player.selectAudioTrack(option.track, 0.5)
      setAvailableAudioTracks(buildPlayerAudioTrackOptions(player.getAudioTracks()))
      setActivePopover(null)
    },
    []
  )

  const applySubtitle = useCallback(async (track: PlayerSubtitleTrack | null) => {
    const player = playerRef.current
    if (!player) return
    if (!track) {
      player.selectTextTrack(null)
      setSelectedSubtitle(null)
    } else {
      let textTracks = player.getTextTracks()
      let match = textTracks.find(
        (t) =>
          t.language === track.languageCode ||
          t.label?.toLowerCase() === track.label.toLowerCase()
      )
      if (!match) {
        try {
          match = await player.addTextTrackAsync(
            track.url,
            track.languageCode,
            'subtitles',
            'text/vtt',
            undefined,
            track.label
          )
        } catch {
          textTracks = player.getTextTracks()
          match = textTracks[0]
        }
      }
      if (match) {
        player.selectTextTrack(match)
        setSelectedSubtitle(track.languageCode)
      }
    }
    setActivePopover(null)
  }, [])

  useEffect(() => {
    const onFsChange = (): void => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (isPip || target?.closest('dialog, input, textarea, [contenteditable="true"]')) {
        return
      }

      if (e.key === 'Escape') {
        if (activePopover) setActivePopover(null)
        else if (activeTab) setActiveTab(null)
        else if (document.fullscreenElement) void document.exitFullscreen()
        else onBack()
        return
      }

      if (e.key.toLowerCase() === 'd' && onDownloadVideo && !video.localMediaUrl) {
        onDownloadVideo(video)
        return
      }

      const el = videoRef.current
      if (!el) return

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault()
          togglePlay()
          break
        case 'j':
          e.preventDefault()
          seekBy(-10)
          break
        case 'l':
          e.preventDefault()
          seekBy(10)
          break
        case 'arrowleft':
          e.preventDefault()
          seekBy(-5)
          break
        case 'arrowright':
          e.preventDefault()
          seekBy(5)
          break
        case 'arrowup':
          e.preventDefault()
          el.volume = Math.min(1, el.volume + 0.1)
          el.muted = false
          break
        case 'arrowdown':
          e.preventDefault()
          el.volume = Math.max(0, el.volume - 0.1)
          break
        case 'm':
          el.muted = !el.muted
          break
        case 'f':
          toggleFullscreen()
          break
        case 'c':
          if (selectedSubtitle) void applySubtitle(null)
          else if (meta?.subtitles[0]) void applySubtitle(meta.subtitles[0])
          break
        case '<': {
          const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number])
          if (idx > 0) applySpeed(SPEED_OPTIONS[idx - 1] ?? 1)
          break
        }
        case '>': {
          const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number])
          if (idx >= 0 && idx < SPEED_OPTIONS.length - 1) applySpeed(SPEED_OPTIONS[idx + 1] ?? 1)
          break
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activePopover,
    activeTab,
    applySpeed,
    applySubtitle,
    isPip,
    meta,
    onBack,
    onDownloadVideo,
    playbackRate,
    seekBy,
    selectedSubtitle,
    toggleFullscreen,
    togglePlay,
    video
  ])

  const progressFraction = useMemo(() => {
    if (duration <= 0) return 0
    return Math.min(1, Math.max(0, currentTime / duration))
  }, [currentTime, duration])

  const bufferedFraction = useMemo(() => {
    if (duration <= 0) return 0
    return Math.min(1, Math.max(0, bufferedEnd / duration))
  }, [bufferedEnd, duration])

  const handleProgressSeek = (event: React.MouseEvent<HTMLDivElement>): void => {
    const bar = progressRef.current
    const el = videoRef.current
    if (!bar || !el || duration <= 0) return
    const rect = bar.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    el.currentTime = ratio * duration
    showControlsTemporarily()
  }

  const handleTimeUpdate = (el: HTMLVideoElement): void => {
    setCurrentTime(el.currentTime)
    onPlaybackTimeChangeRef.current?.(el.currentTime)
    if (el.buffered.length > 0) {
      setBufferedEnd(el.buffered.end(el.buffered.length - 1))
    }

    for (const seg of meta?.sponsorSegments ?? []) {
      const key = `${seg.category}:${seg.startSeconds}`
      if (
        !skippedRef.current.has(key) &&
        el.currentTime >= seg.startSeconds &&
        el.currentTime < seg.endSeconds - 0.5
      ) {
        skippedRef.current.add(key)
        el.currentTime = seg.endSeconds
        setSponsorNotice(`Skipped ${seg.category}`)
        setTimeout(() => setSponsorNotice(null), 2200)
        break
      }
    }
  }

  const chromeActive =
    controlsVisible || !playing || Boolean(activePopover) || Boolean(activeTab) || loading
  const isMac = platformInfo.platform === 'darwin'

  // Remote control (TV). With the controls hidden, Left/Right seek and any other direction or OK brings the
  // controls back on the play button; with them showing, the D-pad moves between buttons (spatial navigation),
  // Left/Right on the timeline seek, and Back hides the controls before it leaves the player.
  const tvStateRef = useRef({ chromeActive, playing, activePopover, activeTab, seekBy, togglePlay, showControlsTemporarily })
  // Runs after every render on purpose: the remote handlers read the latest state from it.
  useEffect(() => {
    tvStateRef.current = { chromeActive, playing, activePopover, activeTab, seekBy, togglePlay, showControlsTemporarily }
  })
  useEffect(() => {
    if (!IS_TV || isPip) return undefined
    const focusIn = (selector: string): void => {
      const el = stageRef.current?.querySelector<HTMLElement>(selector)
      if (el) focusTvElement(el)
    }
    // Start on the play button so OK pauses straight away.
    const initial = setTimeout(() => focusIn('.player-play-btn'), 0)
    const offKeys = pushTvKeyOwner((e) => {
      if (document.querySelector('dialog[open]')) return false
      const s = tvStateRef.current
      const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
      const step = e.key === 'ArrowLeft' ? -10 : 10
      if (!s.chromeActive) {
        if (horizontal) {
          s.seekBy(step)
          s.showControlsTemporarily()
          focusIn('.player-progress-track')
          return true
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter') {
          s.showControlsTemporarily()
          focusIn('.player-play-btn')
          return true
        }
        return false
      }
      if (e.key === 'Escape' && s.playing && !s.activePopover && !s.activeTab) {
        setControlsVisible(false)
        return true
      }
      s.showControlsTemporarily()
      if (horizontal && document.activeElement === progressRef.current) {
        s.seekBy(step)
        return true
      }
      return false
    })
    const offMedia = onTvMediaKey((key) => {
      const s = tvStateRef.current
      const el = videoRef.current
      if (!el) return
      if (key === 'playpause') s.togglePlay()
      else if (key === 'play') void el.play().catch(() => undefined)
      else if (key === 'pause' || key === 'stop') el.pause()
      else if (key === 'forward') s.seekBy(10)
      else if (key === 'rewind') s.seekBy(-10)
      else return
      s.showControlsTemporarily()
    })
    return () => {
      clearTimeout(initial)
      offKeys()
      offMedia()
      // Leaving the player: give focus back to the screen underneath.
      setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) focusTvDefault()
      }, 60)
    }
  }, [isPip])

  return (
    <div
      ref={stageRef}
      className={`player-stage ${
        isPip ? 'player-stage--pip glass-surface' : 'player-stage--full view-fade'
      } ${!isPip && !chromeActive ? 'player-stage--idle' : ''}`}
      onMouseMove={isPip ? undefined : showControlsTemporarily}
      onClick={() => {
        if (isPip) {
          onExpandFromPip?.()
          return
        }
        if (activePopover) setActivePopover(null)
        else if (activeTab) setActiveTab(null)
        else togglePlay()
      }}
      onDoubleClick={isPip ? undefined : toggleFullscreen}
    >
      <video
        ref={videoRef}
        className="player-video"
        playsInline
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          if (effectiveQueue.length > 0) {
            handlePlayNextFromQueue()
          }
        }}
        onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration)
          }
        }}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume)
          setMuted(e.currentTarget.muted)
        }}
      />

      {loading && (
        <div className="player-center-status" aria-live="polite">
          <LoaderCircle size={34} className="player-spinner" />
        </div>
      )}

      {!isPip && sponsorNotice && (
        <div className="player-toast glass-surface">{sponsorNotice}</div>
      )}

      {!isPip && error && (
        <div className="player-error glass-surface" role="alert" onClick={(e) => e.stopPropagation()}>
          <p>{error}</p>
          <div className="player-error-actions">
            <button type="button" className="player-pill-btn" onClick={onBack}>
              Back
            </button>
          </div>
        </div>
      )}

      {isPip ? (
        <div className="player-pip-overlay">
          <div className="player-pip-top">
            <div className="player-pip-title-wrap">
              <span className="player-pip-title">{meta?.title ?? video.title}</span>
              {effectiveQueue.length > 0 && (
                <span className="player-pip-queue-badge">Queue · {effectiveQueue.length}</span>
              )}
            </div>

            <div className="player-pip-top-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="player-pip-btn"
                aria-label="Expand player"
                title="Expand player"
                onClick={() => onExpandFromPip?.()}
              >
                <Maximize2 size={14} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="player-pip-btn"
                aria-label="Close mini player"
                title="Close"
                onClick={onBack}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="player-pip-bottom">
            <div className="player-pip-controls" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="player-pip-btn"
                aria-label="Rewind 10 seconds"
                title="Rewind 10s"
                onClick={() => seekBy(-10)}
              >
                <RotateCcw size={13} strokeWidth={2.1} />
              </button>

              <button
                type="button"
                className="player-pip-btn"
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
                className="player-pip-btn"
                aria-label="Forward 10 seconds"
                title="Forward 10s"
                onClick={() => seekBy(10)}
              >
                <RotateCw size={13} strokeWidth={2.1} />
              </button>

              {effectiveQueue.length > 0 && (
                <button
                  type="button"
                  className="player-pip-btn"
                  aria-label="Play next in queue"
                  title="Next in queue"
                  onClick={handlePlayNextFromQueue}
                >
                  <SkipForward size={14} strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="player-pip-progress">
              <div
                className="player-pip-progress-fill"
                style={{ width: `${progressFraction * 100}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div
            className={`player-top-bar ${isMac ? 'player-top-bar--mac' : ''} ${
              chromeActive ? 'player-chrome--visible' : 'player-chrome--hidden'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="player-top-left">
              <button
                type="button"
                className="player-back-pill glass-surface"
                onClick={onBack}
                aria-label="Back"
              >
                <ArrowLeft size={16} strokeWidth={2} />
                <span>Back</span>
              </button>

              <button
                type="button"
                className="player-back-pill glass-surface"
                onClick={openSearchInPip}
                aria-label="Search videos"
              >
                <Search size={15} strokeWidth={2} />
                <span>Search</span>
              </button>
            </div>
          </div>

          <div
            className={`player-bottom-chrome ${
              chromeActive ? 'player-chrome--visible' : 'player-chrome--hidden'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
        {activeTab && (
          <div className="player-tab-panel glass-surface calm-scroll">
            {activeTab === 'info' && (
              <div className="player-info-pane">
                <h2 className="player-info-title">{meta?.title ?? video.title}</h2>
                <p className="player-info-channel">{meta?.channelName ?? video.channelName}</p>
                <p className="player-info-desc">
                  {meta?.description || 'No description available.'}
                </p>
              </div>
            )}
            {activeTab === 'chapters' && (
              <div className="player-chapters-list">
                {(meta?.chapters ?? []).length === 0 ? (
                  <p className="player-info-desc">No chapters found in this video.</p>
                ) : (
                  meta?.chapters.map((ch) => (
                    <button
                      key={ch.startSeconds}
                      type="button"
                      className="player-chapter-row"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.currentTime = ch.startSeconds
                        setActiveTab(null)
                      }}
                    >
                      <span className="player-chapter-time">{formatClock(ch.startSeconds)}</span>
                      <span>{ch.title}</span>
                    </button>
                  ))
                )}
              </div>
            )}
            {activeTab === 'upnext' && (
              <div className="player-upnext-row">
                {(meta?.upNext ?? []).map((nextItem) => {
                  const isQueued = queuedIds.has(nextItem.id)
                  return (
                    <div key={nextItem.id} className="player-upnext-card-wrap">
                      <button
                        type="button"
                        className="player-upnext-card"
                        onClick={() => {
                          setActiveTab(null)
                          onSelectVideo?.(nextItem)
                        }}
                      >
                        <img src={nextItem.thumbnailUrl} alt="" />
                        <span className="player-upnext-title">{nextItem.title}</span>
                        <span className="player-upnext-sub">{nextItem.channelName}</span>
                      </button>
                      <button
                        type="button"
                        className={`player-upnext-queue-btn ${
                          isQueued ? 'player-upnext-queue-btn--added' : ''
                        }`}
                        aria-label={isQueued ? 'In queue' : `Add ${nextItem.title} to queue`}
                        disabled={isQueued}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleAddToQueue(nextItem)
                        }}
                      >
                        {isQueued ? <Check size={12} /> : <ListPlus size={12} />}
                        <span>{isQueued ? 'Queued' : 'Queue'}</span>
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            {activeTab === 'queue' && (
              <div className="player-queue-pane">
                <div className="player-queue-head">
                  <span className="player-queue-count">
                    {effectiveQueue.length === 0
                      ? 'Queue is empty'
                      : `${effectiveQueue.length} ${effectiveQueue.length === 1 ? 'video' : 'videos'} up next`}
                  </span>
                  <div className="player-queue-head-actions">
                    <button
                      type="button"
                      className="player-queue-action-btn"
                      onClick={openSearchInPip}
                    >
                      <Search size={13} />
                      <span>Search videos</span>
                    </button>
                    {effectiveQueue.length > 0 && (
                      <button
                        type="button"
                        className="player-queue-action-btn"
                        onClick={handleClearQueue}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {effectiveQueue.length === 0 ? (
                  <p className="player-info-desc">
                    Use Search next to Back to add videos to your queue while playback continues.
                  </p>
                ) : (
                  <div className="player-upnext-row">
                    {effectiveQueue.map((item, idx) => (
                      <div key={item.id} className="player-upnext-card-wrap">
                        <button
                          type="button"
                          className="player-upnext-card"
                          onClick={() => {
                            setActiveTab(null)
                            handlePlayFromQueue(item)
                          }}
                        >
                          <div className="player-queue-thumb-wrap">
                            <img src={item.thumbnailUrl} alt="" />
                            <span className="player-queue-index">#{idx + 1}</span>
                          </div>
                          <span className="player-upnext-title">{item.title}</span>
                          <span className="player-upnext-sub">{item.channelName}</span>
                        </button>
                        <button
                          type="button"
                          className="player-queue-remove-btn"
                          aria-label={`Remove ${item.title} from queue`}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRemoveFromQueue(item.id)
                          }}
                        >
                          <X size={13} strokeWidth={2.2} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="player-meta-row">
          <div className="player-titles">
            {onOpenChannel && (meta?.channelId ?? video.channelId) ? (
              <button
                type="button"
                className="player-channel player-channel--link"
                onClick={() => {
                  const cid = meta?.channelId ?? video.channelId
                  if (!cid) return
                  if (document.fullscreenElement) {
                    void document.exitFullscreen().catch(() => undefined)
                  }
                  onOpenChannel(cid)
                }}
              >
                {meta?.channelName ?? video.channelName}
                {video.publishedText ? ` · ${video.publishedText}` : ''}
              </button>
            ) : (
              <p className="player-channel">
                {meta?.channelName ?? video.channelName}
                {video.publishedText ? ` · ${video.publishedText}` : ''}
              </p>
            )}
            <h1 className="player-title">{meta?.title ?? video.title}</h1>
          </div>

          <div className="player-actions-wrap">
            {activePopover === 'audio' && (
              <div className="player-popover glass-surface" role="menu">
                <div className="player-popover-header">AUDIO TRACK</div>
                {availableAudioTracks.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`player-popover-row ${
                      option.active ? 'player-popover-row--active' : ''
                    }`}
                    onClick={() => applyAudioTrack(option)}
                  >
                    <span className="player-popover-label-wrap">
                      <span>{option.label}</span>
                      {option.isOriginal && (
                        <span className="player-popover-badge">Original</span>
                      )}
                    </span>
                    {option.active && <Check size={15} strokeWidth={2.2} />}
                  </button>
                ))}
              </div>
            )}

            {activePopover === 'subtitles' && (
              <div className="player-popover glass-surface" role="menu">
                <div className="player-popover-header">SUBTITLES</div>
                <button
                  type="button"
                  className={`player-popover-row ${
                    selectedSubtitle === null ? 'player-popover-row--active' : ''
                  }`}
                  onClick={() => void applySubtitle(null)}
                >
                  <span>Off</span>
                  {selectedSubtitle === null && <Check size={15} strokeWidth={2.2} />}
                </button>
                {(meta?.subtitles ?? []).slice(0, 10).map((track) => {
                  const active = selectedSubtitle === track.languageCode
                  return (
                    <button
                      key={`${track.languageCode}-${track.isAutoGenerated}`}
                      type="button"
                      className={`player-popover-row ${
                        active ? 'player-popover-row--active' : ''
                      }`}
                      onClick={() => void applySubtitle(track)}
                    >
                      <span>{track.label}</span>
                      {active && <Check size={15} strokeWidth={2.2} />}
                    </button>
                  )
                })}
              </div>
            )}

            {activePopover === 'speed' && (
              <div className="player-popover glass-surface" role="menu">
                <div className="player-popover-header">SPEED</div>
                {SPEED_OPTIONS.map((rate) => {
                  const active = Math.abs(playbackRate - rate) < 0.01
                  return (
                    <button
                      key={rate}
                      type="button"
                      className={`player-popover-row ${
                        active ? 'player-popover-row--active' : ''
                      }`}
                      onClick={() => applySpeed(rate)}
                    >
                      <span>{rate}x</span>
                      {active && <Check size={15} strokeWidth={2.2} />}
                    </button>
                  )
                })}
              </div>
            )}

            {activePopover === 'quality' && (
              <div className="player-popover glass-surface" role="menu">
                <div className="player-popover-header">QUALITY</div>
                {availableQualities.map((q) => {
                  const active = selectedQuality === q.id
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className={`player-popover-row ${
                        active ? 'player-popover-row--active' : ''
                      }`}
                      onClick={() => applyQuality(q)}
                    >
                      <span>{q.label}</span>
                      {active && <Check size={15} strokeWidth={2.2} />}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="player-icon-bar">
              <button
                type="button"
                className="player-icon-btn"
                aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                onClick={() => {
                  if (videoRef.current) videoRef.current.muted = !videoRef.current.muted
                }}
              >
                {muted || volume === 0 ? (
                  <VolumeX size={18} strokeWidth={1.9} />
                ) : (
                  <Volume2 size={18} strokeWidth={1.9} />
                )}
              </button>

              {!video.localMediaUrl && (
                <>
                  {availableAudioTracks.length > 0 && (
                    <button
                      type="button"
                      className={`player-icon-btn ${
                        activePopover === 'audio' ? 'player-icon-btn--open' : ''
                      }`}
                      aria-label="Audio track"
                      title="Audio track"
                      onClick={() =>
                        setActivePopover((p) => (p === 'audio' ? null : 'audio'))
                      }
                    >
                      <AudioLines size={18} strokeWidth={1.9} />
                    </button>
                  )}

                  <button
                    type="button"
                    className={`player-icon-btn ${
                      activePopover === 'subtitles' ? 'player-icon-btn--open' : ''
                    }`}
                    aria-label="Subtitles"
                    onClick={() =>
                      setActivePopover((p) => (p === 'subtitles' ? null : 'subtitles'))
                    }
                  >
                    <Captions size={18} strokeWidth={1.9} />
                  </button>

                  <button
                    type="button"
                    className={`player-icon-btn ${
                      activePopover === 'speed' ? 'player-icon-btn--open' : ''
                    }`}
                    aria-label="Playback speed"
                    onClick={() => setActivePopover((p) => (p === 'speed' ? null : 'speed'))}
                  >
                    <Gauge size={18} strokeWidth={1.9} />
                  </button>

                  <button
                    type="button"
                    className={`player-icon-btn ${
                      activePopover === 'quality' ? 'player-icon-btn--open' : ''
                    }`}
                    aria-label="Video quality"
                    onClick={() =>
                      setActivePopover((p) => (p === 'quality' ? null : 'quality'))
                    }
                  >
                    <SlidersHorizontal size={18} strokeWidth={1.9} />
                  </button>

                  {onSaveToPlaylist && (
                    <button
                      type="button"
                      className="player-icon-btn"
                      aria-label="Save to playlist"
                      title="Save to playlist"
                      onClick={() => {
                        if (document.fullscreenElement) {
                          void document.exitFullscreen().catch(() => undefined)
                        }
                        onSaveToPlaylist(video)
                      }}
                    >
                      <BookmarkPlus size={18} strokeWidth={1.9} />
                    </button>
                  )}

                  {onDownloadVideo && (
                    <button
                      type="button"
                      className="player-icon-btn"
                      aria-label="Download video"
                      onClick={() => {
                        if (document.fullscreenElement) {
                          void document.exitFullscreen().catch(() => undefined)
                        }
                        onDownloadVideo(video)
                      }}
                    >
                      <Download size={18} strokeWidth={1.9} />
                    </button>
                  )}
                </>
              )}

              {effectiveQueue.length > 0 && (
                <button
                  type="button"
                  className="player-icon-btn"
                  aria-label="Play next in queue"
                  title="Next in queue"
                  onClick={handlePlayNextFromQueue}
                >
                  <SkipForward size={18} strokeWidth={1.9} />
                </button>
              )}

              <button
                type="button"
                className="player-icon-btn"
                aria-label="Picture in Picture"
                onClick={togglePiP}
              >
                <PictureInPicture2 size={18} strokeWidth={1.9} />
              </button>

              <button
                type="button"
                className="player-icon-btn"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                onClick={toggleFullscreen}
              >
                {isFullscreen ? (
                  <Minimize size={18} strokeWidth={1.9} />
                ) : (
                  <Maximize size={18} strokeWidth={1.9} />
                )}
              </button>
            </div>
          </div>
        </div>

        <div
          ref={progressRef}
          className="player-progress-track"
          role="slider"
          aria-label="Seek timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={handleProgressSeek}
        >
          <div
            className="player-progress-buffered"
            style={{ width: `${bufferedFraction * 100}%` }}
          />
          {duration > 0 &&
            (meta?.sponsorSegments ?? []).map((seg) => {
              const left = Math.max(0, Math.min(100, (seg.startSeconds / duration) * 100))
              const width = Math.max(0.5, Math.min(100 - left, ((seg.endSeconds - seg.startSeconds) / duration) * 100))
              return (
                <div
                  key={`${seg.category}-${seg.startSeconds}`}
                  className="player-progress-sponsor"
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
              )
            })}
          <div className="player-progress-fill" style={{ width: `${progressFraction * 100}%` }} />
          <div className="player-progress-knob" style={{ left: `${progressFraction * 100}%` }} />
        </div>

        <div className="player-bottom-footer">
          <div className="player-tabs-row">
            <button
              type="button"
              className={`player-text-tab ${activeTab === 'info' ? 'player-text-tab--active' : ''}`}
              onClick={() => setActiveTab((t) => (t === 'info' ? null : 'info'))}
            >
              Info
            </button>
            {!video.localMediaUrl && (
              <>
                <button
                  type="button"
                  className={`player-text-tab ${activeTab === 'chapters' ? 'player-text-tab--active' : ''}`}
                  onClick={() => setActiveTab((t) => (t === 'chapters' ? null : 'chapters'))}
                >
                  Chapters
                </button>
                <button
                  type="button"
                  className={`player-text-tab ${activeTab === 'upnext' ? 'player-text-tab--active' : ''}`}
                  onClick={() => setActiveTab((t) => (t === 'upnext' ? null : 'upnext'))}
                >
                  Up Next
                </button>
              </>
            )}
            <button
              type="button"
              className={`player-text-tab ${activeTab === 'queue' ? 'player-text-tab--active' : ''}`}
              onClick={() => setActiveTab((t) => (t === 'queue' ? null : 'queue'))}
            >
              {effectiveQueue.length > 0 ? `Queue (${effectiveQueue.length})` : 'Queue'}
            </button>
          </div>

          <div className="player-transport-row">
            <button
              type="button"
              className="player-skip-btn"
              aria-label="Rewind 10 seconds"
              title="Rewind 10s (J)"
              onClick={() => seekBy(-10)}
            >
              <RotateCcw size={20} strokeWidth={1.9} />
              <span className="player-skip-num">10</span>
            </button>

            <button
              type="button"
              className="player-play-btn"
              aria-label={playing ? 'Pause' : 'Play'}
              title={playing ? 'Pause (Space)' : 'Play (Space)'}
              onClick={togglePlay}
            >
              {playing ? (
                <Pause size={18} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={18} fill="currentColor" strokeWidth={0} />
              )}
            </button>

            <button
              type="button"
              className="player-skip-btn"
              aria-label="Forward 10 seconds"
              title="Forward 10s (L)"
              onClick={() => seekBy(10)}
            >
              <RotateCw size={20} strokeWidth={1.9} />
              <span className="player-skip-num">10</span>
            </button>
          </div>

          <div className="player-time-row">
            <span>{formatClock(currentTime)}</span>
            <span>
              {duration > 0 ? `-${formatClock(Math.max(0, duration - currentTime))}` : '--:--'}
            </span>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  )
}
