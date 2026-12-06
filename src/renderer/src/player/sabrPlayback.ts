import shaka from 'shaka-player/dist/shaka-player.compiled'
import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter'
import type { PlayerLoadResult } from '@shared/types'
import { botguardService } from './BotguardService'
import { ShakaPlayerAdapter } from './ShakaPlayerAdapter'

export interface SabrSessionHandle {
  player: shaka.Player
  adapter: SabrStreamingAdapter
  data: PlayerLoadResult
  dispose: () => void
}

// Track active teardown promises and session ownership per media element so a new Shaka
// instance never calls attach() while the previous player is still asynchronously unloading.
const pendingDisposals = new WeakMap<HTMLMediaElement, Promise<void>>()
const activeOwnerByElement = new WeakMap<HTMLMediaElement, symbol>()

export async function attachSabrPlayback(options: {
  mediaElement: HTMLMediaElement
  profileId: string
  videoId: string
  maxHeight?: number
  /** Highest resolution once playback has started (the fast start begins at maxHeight). Default: no limit. */
  ceilingHeight?: number
  startSeconds?: number
  onMeta?: (data: PlayerLoadResult) => void
  onTracksChanged?: (player: shaka.Player) => void
  onError?: (message: string) => void
  isDisposed: () => boolean
}): Promise<SabrSessionHandle | null> {
  shaka.polyfill.installAll()
  const player = new shaka.Player()

  player.configure({
    abr: {
      enabled: true,
      restrictions: { maxHeight: options.maxHeight ?? 1080 }
    },
    streaming: { bufferingGoal: 30, rebufferingGoal: 0.3 },
    manifest: { disableThumbnails: true },
    // Prefer the original ('main') track and Opus (48 kHz). Otherwise ABR's low start picks
    // itag 139 (HE-AAC, 22 kHz), which Chromium can decode as silence, or defaults to a dub.
    preferredAudio: [
      { role: 'main', codec: 'opus' },
      { role: 'main' },
      { codec: 'opus' }
    ],
    mediaSource: {
      modifyCueCallback: (cue: shaka.text.Cue) => {
        const centerCue = (c: shaka.text.Cue): void => {
          c.position = null
          c.positionAlign = shaka.text.Cue.positionAlign.AUTO
          c.size = 0
          c.textAlign = shaka.text.Cue.textAlign.CENTER
          c.line = null
          c.lineAlign = shaka.text.Cue.lineAlign.START
          if (c.region) c.region.id = ''
          for (const nested of c.nestedCues) centerCue(nested)
        }
        while (
          cue.nestedCues.length >= 2 &&
          !cue.nestedCues[0]!.lineBreak &&
          cue.nestedCues[0]!.nestedCues.length === 0 &&
          cue.nestedCues[0]!.payload.trim() === '' &&
          cue.nestedCues[1]!.lineBreak
        ) {
          cue.nestedCues.splice(0, 2)
        }
        while (
          cue.nestedCues.length >= 2 &&
          !cue.nestedCues[cue.nestedCues.length - 1]!.lineBreak &&
          cue.nestedCues[cue.nestedCues.length - 1]!.nestedCues.length === 0 &&
          cue.nestedCues[cue.nestedCues.length - 1]!.payload.trim() === '' &&
          cue.nestedCues[cue.nestedCues.length - 2]!.lineBreak
        ) {
          cue.nestedCues.splice(cue.nestedCues.length - 2, 2)
        }
        centerCue(cue)
      }
    }
  })

  const onPlayerError = (event: Event): void => {
    const detail = (event as CustomEvent<{ detail?: { message?: string } }>).detail
    const msg = detail?.detail?.message
    if (msg && !options.isDisposed()) {
      options.onError?.(`Playback error: ${msg}`)
    }
  }
  const handleTracksChanged = (): void => {
    options.onTracksChanged?.(player)
  }

  player.addEventListener('error', onPlayerError)
  player.addEventListener('trackschanged', handleTracksChanged)
  player.addEventListener('adaptation', handleTracksChanged)

  let adapter: SabrStreamingAdapter | null = null
  let isCleanedUp = false
  let attachedToElement = false
  const sessionToken = Symbol('sabr-session')

  const dispose = (): void => {
    if (isCleanedUp) return
    isCleanedUp = true
    player.removeEventListener('error', onPlayerError)
    player.removeEventListener('trackschanged', handleTracksChanged)
    player.removeEventListener('adaptation', handleTracksChanged)
    adapter?.dispose()
    adapter = null
    if (!attachedToElement) {
      void player.destroy().catch(() => undefined)
      return
    }
    const cleanup = (async () => {
      await player.unload().catch(() => undefined)
      await player.destroy().catch(() => undefined)
      if (activeOwnerByElement.get(options.mediaElement) === sessionToken) {
        activeOwnerByElement.delete(options.mediaElement)
        options.mediaElement.pause()
        options.mediaElement.removeAttribute('src')
        options.mediaElement.load()
      }
    })()
    pendingDisposals.set(options.mediaElement, cleanup)
  }

  let playbackWebPoToken: string | undefined
  let coldStartToken: string | undefined
  let mintPromise: Promise<void> | null = null

  const mintPo = (): Promise<void> => {
    if (playbackWebPoToken) return Promise.resolve()
    mintPromise ??= (async () => {
      try {
        coldStartToken = botguardService.mintColdStartToken(options.videoId)
        playbackWebPoToken = await withTimeout(botguardService.mintWebPoToken(options.videoId), 4000)
      } catch {
        // Cold start token remains available
      } finally {
        mintPromise = null
      }
    })()
    return mintPromise
  }
  // Start minting PoToken in parallel with /player fetch.
  void mintPo()

  const data = await window.tubio.loadPlayerVideo(options.profileId, options.videoId)
  if (options.isDisposed()) {
    dispose()
    return null
  }
  options.onMeta?.(data)

  const prevDisposal = pendingDisposals.get(options.mediaElement)
  if (prevDisposal) {
    await withTimeout(prevDisposal, 1500)
    if (pendingDisposals.get(options.mediaElement) === prevDisposal) {
      pendingDisposals.delete(options.mediaElement)
    }
  }
  if (options.isDisposed()) {
    dispose()
    return null
  }

  activeOwnerByElement.set(options.mediaElement, sessionToken)
  attachedToElement = true
  await player.attach(options.mediaElement)
  if (options.isDisposed()) {
    dispose()
    return null
  }

  adapter = new SabrStreamingAdapter({
    playerAdapter: new ShakaPlayerAdapter(),
    clientInfo: data.clientInfo
  })

  adapter.onMintPoToken(async () => {
    // Always wait for a real PoToken: a cold-start token makes the server answer with a
    // multi-second backoff ("Delaying next requests by 4s"), which was the main cause of slow starts.
    if (!playbackWebPoToken) await mintPo()
    return playbackWebPoToken || coldStartToken || ''
  })

  adapter.onReloadPlayerResponse(async (reloadContext) => {
    const reloaded = await window.tubio.reloadPlayerVideo(
      options.profileId,
      options.videoId,
      reloadContext
    )
    if (reloaded.serverAbrStreamingUrl) {
      adapter?.setStreamingURL(reloaded.serverAbrStreamingUrl)
    }
    if (reloaded.ustreamerConfig) {
      adapter?.setUstreamerConfig(reloaded.ustreamerConfig)
    }
  })

  adapter.attach(player)

  if (!data.isLive && !data.isPostLiveDVR) {
    if (data.serverAbrStreamingUrl) adapter.setStreamingURL(data.serverAbrStreamingUrl)
    if (data.ustreamerConfig) adapter.setUstreamerConfig(data.ustreamerConfig)
    if (data.sabrFormats.length > 0) adapter.setServerAbrFormats(data.sabrFormats)
  }

  let manifestUri: string | null = null
  if (data.isLive) {
    manifestUri = data.dashManifestUrl
      ? `${data.dashManifestUrl}/mpd_version/7`
      : data.hlsManifestUrl
  } else if (data.isPostLiveDVR) {
    manifestUri =
      data.hlsManifestUrl ??
      (data.dashManifestUrl ? `${data.dashManifestUrl}/mpd_version/7` : null)
  } else if (data.dashManifestXml) {
    // maxHeight 0 = audio only (Music): drop video adaptation sets so Shaka builds audio-only variants.
    const xml =
      options.maxHeight === 0
        ? data.dashManifestXml.replace(
            /<AdaptationSet\b[^>]*contentType="video"[\s\S]*?<\/AdaptationSet>/g,
            ''
          )
        : data.dashManifestXml
    const bytes = new TextEncoder().encode(xml)
    let binary = ''
    for (const b of bytes) binary += String.fromCharCode(b)
    manifestUri = `data:application/dash+xml;base64,${btoa(binary)}`
  }

  if (!manifestUri) {
    dispose()
    throw new Error('Could not build a playable stream manifest.')
  }

  const resumeAt =
    options.startSeconds !== undefined
      ? options.startSeconds > 0
        ? options.startSeconds
        : undefined
      : data.resumeSeconds > 2
        ? data.resumeSeconds
        : undefined
  await player.load(manifestUri, resumeAt)
  if (options.isDisposed()) {
    dispose()
    return null
  }

  handleTracksChanged()
  await options.mediaElement.play().catch(() => undefined)
  if (!options.isDisposed() && (options.maxHeight ?? 1080) > 0) {
    player.configure('abr.restrictions.maxHeight', options.ceilingHeight ?? Infinity)
  }

  return { player, adapter, data, dispose }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))])
}
