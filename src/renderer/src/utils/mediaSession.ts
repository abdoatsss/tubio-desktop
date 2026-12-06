import { useEffect, useRef } from 'react'

export interface UseMediaSessionOptions {
  enabled: boolean
  title: string
  artist: string
  album?: string
  artworkUrl?: string | null
  playing: boolean
  durationSeconds: number
  currentTimeSeconds: number
  playbackRate?: number
  onPlay?: () => void
  onPause?: () => void
  onPreviousTrack?: () => void
  onNextTrack?: () => void
  onSeekTo?: (seconds: number) => void
  onSeekBy?: (deltaSeconds: number) => void
}

function setActionSafe(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // Unsupported action in current runtime
  }
}

/**
 * Syncs Now Playing metadata, artwork, timeline position, and OS hardware media
 * keys with macOS Control Center / Windows SMTC.
 */
export function useMediaSession(options: UseMediaSessionOptions): void {
  const {
    enabled,
    title,
    artist,
    album,
    artworkUrl,
    playing,
    durationSeconds,
    currentTimeSeconds,
    playbackRate = 1
  } = options

  const callbacksRef = useRef(options)
  useEffect(() => {
    callbacksRef.current = options
  })

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return
    }

    const artwork: MediaImage[] =
      artworkUrl && /^https?:|^data:/i.test(artworkUrl)
        ? [
            { src: artworkUrl, sizes: '256x256' },
            { src: artworkUrl, sizes: '512x512' }
          ]
        : []

    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || 'Tubio',
      artist: artist || 'Tubio',
      album: album || '',
      artwork
    })
  }, [album, artist, artworkUrl, enabled, title])

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return
    }
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  }, [enabled, playing])

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return
    const safePos = Math.min(durationSeconds, Math.max(0, currentTimeSeconds || 0))
    const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1
    try {
      navigator.mediaSession.setPositionState({
        duration: durationSeconds,
        playbackRate: safeRate,
        position: safePos
      })
    } catch {
      // Ignore transient invalid position states during stream switches
    }
  }, [currentTimeSeconds, durationSeconds, enabled, playbackRate])

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return
    }

    setActionSafe('play', () => callbacksRef.current.onPlay?.())
    setActionSafe('pause', () => callbacksRef.current.onPause?.())
    setActionSafe('previoustrack', () => callbacksRef.current.onPreviousTrack?.())
    setActionSafe('nexttrack', () => callbacksRef.current.onNextTrack?.())
    setActionSafe('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        callbacksRef.current.onSeekTo?.(details.seekTime)
      }
    })
    setActionSafe('seekbackward', (details) => {
      callbacksRef.current.onSeekBy?.(-(details.seekOffset || 10))
    })
    setActionSafe('seekforward', (details) => {
      callbacksRef.current.onSeekBy?.(details.seekOffset || 10)
    })

    return () => {
      setActionSafe('play', null)
      setActionSafe('pause', null)
      setActionSafe('previoustrack', null)
      setActionSafe('nexttrack', null)
      setActionSafe('seekto', null)
      setActionSafe('seekbackward', null)
      setActionSafe('seekforward', null)
      navigator.mediaSession.metadata = null
      navigator.mediaSession.playbackState = 'none'
    }
  }, [enabled])
}
