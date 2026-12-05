import { Constants, Utils, YT, type Innertube } from 'youtubei.js'
import { buildSabrFormat } from 'googlevideo/utils'
import { buildURL, GOOG_API_KEY } from 'bgutils-js/utils'
import {
  buildHeroThumbnailUrl,
  extractText,
  mapFeedNodeToCard,
  pickBestThumbnailUrl,
  type RawFeedNode
} from '@shared/feedMapper'
import type {
  DirectStreamOption,
  PlayerLoadResult,
  PlayerReloadResult,
  PlayerSubtitleTrack,
  SponsorSegment,
  VideoCardItem,
  WatchChapter
} from '@shared/types'

interface CacheEntry {
  expiresAt: number
  data: PlayerLoadResult
}

const PREFETCH_TTL_MS = 3 * 60 * 1000
const playerCache = new Map<string, CacheEntry>()
const inflightPrefetch = new Map<string, Promise<PlayerLoadResult>>()

export function getCachedPlayerVideo(
  profileId: string,
  videoId: string
): PlayerLoadResult | null {
  const key = `${profileId}:${videoId}`
  const hit = playerCache.get(key)
  if (!hit) return null
  if (Date.now() > hit.expiresAt) {
    playerCache.delete(key)
    return null
  }
  return hit.data
}

export async function prefetchPlayerVideoData(
  innertube: Innertube,
  profileId: string,
  videoId: string,
  resumeSeconds: number,
  sponsorBlockEnabled: boolean
): Promise<PlayerLoadResult> {
  const cached = getCachedPlayerVideo(profileId, videoId)
  if (cached) {
    return { ...cached, resumeSeconds }
  }
  const key = `${profileId}:${videoId}`
  const existing = inflightPrefetch.get(key)
  if (existing) {
    const res = await existing
    return { ...res, resumeSeconds }
  }

  const promise = fetchPlayerVideoData(
    innertube,
    videoId,
    resumeSeconds,
    sponsorBlockEnabled
  )
    .then((data) => {
      playerCache.set(key, { expiresAt: Date.now() + PREFETCH_TTL_MS, data })
      return data
    })
    .finally(() => {
      inflightPrefetch.delete(key)
    })

  inflightPrefetch.set(key, promise)
  return promise
}

/**
 * SABR stream client. The WEB client now needs a session-bound PoToken on /player and gets
 * throttled ("backoff 4-5 s") or rejected ("sabr.malformed_config") without one. googlevideo's
 * own Shaka example requests /player as VISIONOS for this reason; we do the same.
 */
const STREAM_CLIENT = 'VISIONOS'

async function requestPlayerInfo(
  innertube: Innertube,
  videoId: string,
  reloadPlaybackContext?: unknown
): Promise<YT.VideoInfo> {
  const response = await innertube.actions.execute('/player', {
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
    client: STREAM_CLIENT,
    playbackContext: {
      contentPlaybackContext: {
        signatureTimestamp: innertube.session.player?.signature_timestamp
      },
      ...(reloadPlaybackContext ? { reloadPlaybackContext } : {})
    }
  })
  return new YT.VideoInfo([response], innertube.actions, Utils.generateRandomString(16))
}

export async function fetchPlayerVideoData(
  innertube: Innertube,
  videoId: string,
  resumeSeconds = 0,
  sponsorBlockEnabled = true
): Promise<PlayerLoadResult> {
  const [info, sponsorSegments] = await Promise.all([
    requestPlayerInfo(innertube, videoId),
    sponsorBlockEnabled ? fetchSponsorSegments(videoId) : Promise.resolve([])
  ])

  const status = info.playability_status?.status
  if (status && status !== 'OK') {
    throw new Error(info.playability_status?.reason || `Video unavailable (${status})`)
  }

  const isLive = Boolean(info.basic_info.is_live)
  const isPostLiveDVR = Boolean(
    info.basic_info.is_post_live_dvr ||
      (info.basic_info.is_live_content &&
        (info.streaming_data?.dash_manifest_url || info.streaming_data?.hls_manifest_url))
  )

  const streamingData = info.streaming_data
  if (!streamingData) {
    throw new Error('No playable streams returned for this video.')
  }

  let serverAbrStreamingUrl: string | null = null
  if (streamingData.server_abr_streaming_url && innertube.session.player) {
    serverAbrStreamingUrl = await innertube.session.player.decipher(
      streamingData.server_abr_streaming_url
    )
  }

  const ustreamerConfig =
    info.player_config?.media_common_config?.media_ustreamer_request_config
      ?.video_playback_ustreamer_config ?? null

  const sabrFormats = (streamingData.adaptive_formats ?? []).map((format) =>
    buildSabrFormat(format as unknown as Parameters<typeof buildSabrFormat>[0])
  )

  let dashManifestXml: string | null = null
  if (!isLive && !isPostLiveDVR) {
    dashManifestXml = await info.toDash({
      manifest_options: {
        is_sabr: true,
        captions_format: 'vtt',
        include_thumbnails: false
      }
    })
  }

  const { directVideoStreams, directAudioStreams } = extractDirectStreams(
    streamingData.adaptive_formats ?? []
  )

  const clientNameKey = innertube.session.context.client.clientName
  const rawClientId =
    Constants.CLIENT_NAME_IDS[clientNameKey as keyof typeof Constants.CLIENT_NAME_IDS] ?? '1'

  const subtitles: PlayerSubtitleTrack[] = (info.captions?.caption_tracks ?? [])
    .filter((t) => Boolean(t.base_url))
    .map((track) => ({
      label: track.name?.text ?? track.language_code ?? 'Subtitles',
      languageCode: track.language_code ?? 'und',
      url: track.base_url.includes('fmt=') ? track.base_url : `${track.base_url}&fmt=vtt`,
      isAutoGenerated: track.kind === 'asr'
    }))

  const description =
    'secondary_info' in info && info.secondary_info
      ? extractText(info.secondary_info.description) || null
      : info.basic_info.short_description ?? null

  const chapters = parseChaptersFromDescription(description ?? '')
  const upNext: VideoCardItem[] =
    'watch_next_feed' in info && Array.isArray(info.watch_next_feed)
      ? info.watch_next_feed
          .map((n) => mapFeedNodeToCard(n as unknown as RawFeedNode))
          .filter((c): c is VideoCardItem => c !== null)
          .slice(0, 16)
      : []

  const thumb =
    pickBestThumbnailUrl(info.basic_info.thumbnail) ??
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

  return {
    videoId,
    title: info.basic_info.title ?? 'Untitled Video',
    channelName: info.basic_info.channel?.name ?? info.basic_info.author ?? 'YouTube',
    channelId: info.basic_info.channel?.id ?? info.basic_info.channel_id ?? null,
    publishedText: null,
    description,
    durationSeconds: info.basic_info.duration ?? 0,
    thumbnailUrl: buildHeroThumbnailUrl(videoId, thumb),
    isLive,
    isPostLiveDVR,
    dashManifestXml,
    hlsManifestUrl: streamingData?.hls_manifest_url ?? null,
    dashManifestUrl: streamingData?.dash_manifest_url ?? null,
    serverAbrStreamingUrl,
    ustreamerConfig,
    sabrFormats,
    directVideoStreams,
    directAudioStreams,
    clientInfo: {
      osName: innertube.session.context.client.osName,
      osVersion: innertube.session.context.client.osVersion,
      clientName: Number.parseInt(String(rawClientId), 10) || 1,
      clientVersion: innertube.session.context.client.clientVersion
    },
    subtitles,
    chapters,
    upNext,
    sponsorSegments,
    resumeSeconds
  }
}

export interface RawAdaptiveFormatLike {
  itag: number
  url?: string
  signature_cipher?: string
  cipher?: string
  mime_type: string
  quality_label?: string
  height?: number
  fps?: number
  has_video: boolean
  has_audio: boolean
  bitrate: number
  content_length?: number
  language?: string | null
  is_original?: boolean
  is_dubbed?: boolean
  is_auto_dubbed?: boolean
  is_descriptive?: boolean
  is_drc?: boolean
  audio_track?: { audio_is_default?: boolean; display_name?: string; id?: string }
  decipher?: (player?: Innertube['session']['player']) => Promise<string>
}

function selectPreferredAudioFormats<T extends RawAdaptiveFormatLike>(audioFormats: T[]): T[] {
  const nonDubbed = audioFormats.filter(
    (f) => !f.is_dubbed && !f.is_auto_dubbed && !f.is_descriptive
  )
  const pool = nonDubbed.length > 0 ? nonDubbed : audioFormats
  const original = pool.filter((f) => f.is_original || f.audio_track?.audio_is_default)
  const preferred = original.length > 0 ? original : pool
  const nonDrc = preferred.filter((f) => !f.is_drc)
  return nonDrc.length > 0 ? nonDrc : preferred
}

function selectAllNonDrcAudioFormats<T extends RawAdaptiveFormatLike>(audioFormats: T[]): T[] {
  const nonDrc = audioFormats.filter((f) => !f.is_drc)
  const pool = nonDrc.length > 0 ? nonDrc : audioFormats
  return [...pool].sort((a, b) => {
    const aOrig = a.is_original || a.audio_track?.audio_is_default ? 1 : 0
    const bOrig = b.is_original || b.audio_track?.audio_is_default ? 1 : 0
    return bOrig - aOrig
  })
}

function toDirectStreamOption(f: RawAdaptiveFormatLike, url: string): DirectStreamOption {
  const isOrig = Boolean(
    f.is_original ||
      f.audio_track?.audio_is_default ||
      (!f.is_dubbed && !f.is_auto_dubbed && !f.is_descriptive && !f.audio_track)
  )
  return {
    itag: f.itag,
    url,
    mimeType: f.mime_type,
    qualityLabel: f.quality_label ?? (f.height ? `${f.height}p` : 'Audio'),
    height: f.height ?? null,
    fps: f.fps ?? null,
    hasVideo: f.has_video,
    hasAudio: f.has_audio,
    bitrate: f.bitrate,
    contentLength: typeof f.content_length === 'number' ? f.content_length : null,
    ...(f.has_audio
      ? {
          audioTrackId: f.audio_track?.id ?? f.language ?? null,
          audioTrackLabel: f.audio_track?.display_name ?? null,
          audioLanguageCode: f.language ?? null,
          isOriginalAudio: isOrig
        }
      : {})
  }
}

export function extractDirectStreams(formats: RawAdaptiveFormatLike[]): {
  directVideoStreams: DirectStreamOption[]
  directAudioStreams: DirectStreamOption[]
} {
  const directVideoStreams: DirectStreamOption[] = []
  const rawAudioFormats: RawAdaptiveFormatLike[] = []

  for (const f of formats) {
    if (!f.url) continue
    if (f.has_video && !f.has_audio) {
      directVideoStreams.push(toDirectStreamOption(f, f.url))
    } else if (!f.has_video && f.has_audio) {
      rawAudioFormats.push(f)
    }
  }

  const directAudioStreams = selectPreferredAudioFormats(rawAudioFormats).map((f) =>
    toDirectStreamOption(f, f.url!)
  )

  return { directVideoStreams, directAudioStreams }
}

export async function extractDecipheredDirectStreams(
  formats: RawAdaptiveFormatLike[],
  player?: Innertube['session']['player'],
  options?: { includeAllAudioTracks?: boolean }
): Promise<{
  directVideoStreams: DirectStreamOption[]
  directAudioStreams: DirectStreamOption[]
}> {
  const rawVideos: RawAdaptiveFormatLike[] = []
  const rawAudios: RawAdaptiveFormatLike[] = []

  for (const f of formats) {
    if (!f.url && !f.signature_cipher && !f.cipher) continue
    if (f.has_video && !f.has_audio) {
      rawVideos.push(f)
    } else if (!f.has_video && f.has_audio) {
      rawAudios.push(f)
    }
  }

  const resolveUrl = async (f: RawAdaptiveFormatLike): Promise<string | null> => {
    if (f.decipher && player) {
      try {
        const deciphered = await f.decipher(player)
        if (deciphered) return deciphered
      } catch {
        // Fall back to raw URL if present
      }
    }
    return f.url ?? null
  }

  const audioFormats = options?.includeAllAudioTracks
    ? selectAllNonDrcAudioFormats(rawAudios)
    : selectPreferredAudioFormats(rawAudios)

  const resolvedVideos = await Promise.all(
    rawVideos.map(async (f) => {
      const url = await resolveUrl(f)
      return url ? toDirectStreamOption(f, url) : null
    })
  )
  const resolvedAudios = await Promise.all(
    audioFormats.map(async (f) => {
      const url = await resolveUrl(f)
      return url ? toDirectStreamOption(f, url) : null
    })
  )

  return {
    directVideoStreams: resolvedVideos.filter((s): s is DirectStreamOption => s !== null),
    directAudioStreams: resolvedAudios.filter((s): s is DirectStreamOption => s !== null)
  }
}

export function parseChaptersFromDescription(description: string): WatchChapter[] {
  const lines = description.split(/\r?\n/)
  const chapters: WatchChapter[] = []
  const seen = new Set<number>()
  const pattern = /(?:^|\s)(\d{1,2}:)?(\d{1,2}):(\d{2})(?:\s+[-–—|•]?\s*)(.+)$/

  for (const line of lines) {
    const match = line.trim().match(pattern)
    if (!match) continue
    const hours = match[1] ? Number.parseInt(match[1].replace(':', ''), 10) : 0
    const mins = Number.parseInt(match[2] ?? '0', 10)
    const secs = Number.parseInt(match[3] ?? '0', 10)
    const startSeconds = hours * 3600 + mins * 60 + secs
    const title = (match[4] ?? '').trim()
    if (!title || seen.has(startSeconds)) continue
    seen.add(startSeconds)
    chapters.push({ title, startSeconds })
  }

  return chapters.sort((a, b) => a.startSeconds - b.startSeconds)
}

async function fetchSponsorSegments(videoId: string): Promise<SponsorSegment[]> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 550)
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(
      videoId
    )}&categories=${encodeURIComponent(
      JSON.stringify(['sponsor', 'selfpromo', 'interaction', 'intro', 'outro'])
    )}`
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) return []
    const json = (await res.json()) as Array<{
      category?: string
      segment?: [number, number]
    }>
    return json
      .filter((s) => Array.isArray(s.segment) && s.segment.length === 2)
      .map((s) => ({
        category: s.category ?? 'sponsor',
        startSeconds: s.segment?.[0] ?? 0,
        endSeconds: s.segment?.[1] ?? 0
      }))
  } catch {
    return []
  }
}

export async function reloadPlayerVideoData(
  innertube: Innertube,
  videoId: string,
  reloadPlaybackContext: unknown
): Promise<PlayerReloadResult> {
  const parsed = await requestPlayerInfo(innertube, videoId, reloadPlaybackContext)

  const serverAbrStreamingUrl =
    parsed.streaming_data?.server_abr_streaming_url && innertube.session.player
      ? await innertube.session.player.decipher(
          parsed.streaming_data.server_abr_streaming_url
        )
      : null

  const ustreamerConfig =
    parsed.player_config?.media_common_config?.media_ustreamer_request_config
      ?.video_playback_ustreamer_config ?? null

  return { serverAbrStreamingUrl, ustreamerConfig }
}

export async function executeWaaRpcPost(
  endpoint: 'Create' | 'GenerateIT',
  bodyJson: string
): Promise<string> {
  const res = await fetch(buildURL(endpoint, true), {
    method: 'POST',
    headers: {
      'content-type': 'application/json+protobuf',
      'x-goog-api-key': GOOG_API_KEY,
      'x-user-agent': 'grpc-web-javascript/0.1'
    },
    body: bodyJson
  })
  if (!res.ok) {
    throw new Error(`WAA ${endpoint} failed with status ${res.status}`)
  }
  return res.text()
}
