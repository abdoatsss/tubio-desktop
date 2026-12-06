import type { MusicItem, PlaylistSummary, SyncedLyricLine, VideoCardItem } from './types'

export interface RawTextLike {
  toString?: () => string
  text?: string
  simpleText?: string
  runs?: Array<{ text?: string }>
}

export interface RawThumbnailLike {
  url?: string
  width?: number
  height?: number
}

export interface RawFeedNode {
  type?: string
  video_id?: string
  id?: string
  content_id?: string
  content_type?: string
  entity_id?: string
  accessibility_text?: string
  title?: RawTextLike
  description_snippet?: RawTextLike
  author?: {
    id?: string
    name?: string
  }
  published?: RawTextLike
  thumbnails?: RawThumbnailLike[]
  thumbnail?: RawThumbnailLike[]
  thumbnail_view_model?: {
    image?: RawThumbnailLike[]
  }
  overlay_metadata?: {
    primary_text?: RawTextLike
    secondary_text?: RawTextLike
  }
  on_tap_endpoint?: {
    payload?: {
      videoId?: string
    }
  }
  content_image?: {
    image?: RawThumbnailLike[]
  }
  endpoint?: {
    payload?: {
      browseId?: string
      videoId?: string
    }
  }
  metadata?: {
    title?: RawTextLike
    metadata?: {
      metadata_rows?: Array<{
        metadata_parts?: Array<{
          text?: RawTextLike
        }>
      }>
    } | null
  } | null
}

export interface RawTvTileRenderer {
  contentId?: string
  contentType?: string
  header?: {
    tileHeaderRenderer?: {
      thumbnail?: {
        thumbnails?: RawThumbnailLike[]
      }
    }
  }
  metadata?: {
    tileMetadataRenderer?: {
      title?: RawTextLike
      lines?: Array<{
        lineRenderer?: {
          items?: Array<{
            lineItemRenderer?: {
              text?: RawTextLike
            }
          }>
        }
      }>
    }
  }
  onSelectCommand?: {
    browseEndpoint?: {
      browseId?: string
    }
    watchEndpoint?: {
      videoId?: string
      playlistId?: string
    }
    watchPlaylistEndpoint?: {
      playlistId?: string
    }
  }
}

export function extractText(value: RawTextLike | string | null | undefined): string {
  if (!value) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value.text === 'string' && value.text.trim()) return value.text.trim()
  if (typeof value.simpleText === 'string' && value.simpleText.trim()) return value.simpleText.trim()
  if (Array.isArray(value.runs)) {
    const joined = value.runs
      .map((run) => run.text ?? '')
      .join('')
      .trim()
    if (joined) return joined
  }
  if (typeof value.toString === 'function') {
    const str = value.toString()
    if (str && str !== '[object Object]') return str.trim()
  }
  return ''
}

export function pickBestThumbnailUrl(thumbnails: RawThumbnailLike[] | undefined): string | null {
  if (!thumbnails || thumbnails.length === 0) return null
  const valid = thumbnails.filter((t) => typeof t.url === 'string' && t.url.length > 0)
  if (valid.length === 0) return null
  const sorted = [...valid].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  const raw = sorted[0]?.url
  if (!raw) return null
  if (raw.startsWith('//')) return `https:${raw}`
  return raw
}

export function buildHeroThumbnailUrl(videoId: string, fallbackUrl: string): string {
  if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`
  }
  return fallbackUrl
}

/**
 * Normalizes a parsed youtubei.js feed node into a plain video card.
 * Intentionally omits view counts, badges, and duration chips per Tubio design rules.
 */
export function mapFeedNodeToCard(
  node: RawFeedNode,
  fallbackChannel?: { name?: string; id?: string | null }
): VideoCardItem | null {
  if (node.type === 'ShortsLockupView' || node.type === 'ReelItem') {
    return null
  }
  if (node.type === 'LockupView' && node.content_type && node.content_type !== 'VIDEO') {
    return null
  }

  const videoId = node.video_id || node.content_id || node.id
  if (!videoId) return null

  if (node.type === 'LockupView') {
    const title = extractText(node.metadata?.title)
    const rows = node.metadata?.metadata?.metadata_rows ?? []
    const firstPart = extractText(rows[0]?.metadata_parts?.[0]?.text)
    const looksLikeMetricOrAge =
      /^\d[\d.,]*\s*[KMB]?(?:\s*(?:views?|watching|Aufrufe))?$/i.test(firstPart) ||
      /\bviews?\b|\bwatching\b|\bAufrufe\b|\bago\b|\bvor\b|streamed|premiered/i.test(firstPart)
    const channelName =
      (!looksLikeMetricOrAge ? firstPart : '') || fallbackChannel?.name?.trim() || 'YouTube'
    const publishedText = extractAgeFromMetadataRows(
      looksLikeMetricOrAge ? [{} as (typeof rows)[number], ...rows] : rows
    )
    const thumbnailUrl =
      pickBestThumbnailUrl(node.content_image?.image) ??
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

    if (!title) return null
    return {
      id: videoId,
      title,
      channelName,
      channelId: fallbackChannel?.id ?? null,
      publishedText,
      thumbnailUrl,
      heroThumbnailUrl: buildHeroThumbnailUrl(videoId, thumbnailUrl),
      description: null
    }
  }

  const title = extractText(node.title)
  if (!title) return null
  const channelName = node.author?.name?.trim() || fallbackChannel?.name?.trim() || 'YouTube'
  const publishedText = extractText(node.published) || null
  const thumbnailUrl =
    pickBestThumbnailUrl(node.thumbnails) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

  return {
    id: videoId,
    title,
    channelName,
    channelId: node.author?.id ?? fallbackChannel?.id ?? null,
    publishedText,
    thumbnailUrl,
    heroThumbnailUrl: buildHeroThumbnailUrl(videoId, thumbnailUrl),
    description: extractText(node.description_snippet) || null
  }
}

export function mapShortNodeToCard(
  node: RawFeedNode,
  fallbackChannel?: { name?: string; id?: string | null }
): VideoCardItem | null {
  if (node.type !== 'ShortsLockupView' && node.type !== 'ReelItem') {
    return mapFeedNodeToCard(node, fallbackChannel)
  }
  const rawEntityId = node.entity_id?.startsWith('shorts-shelf-item-')
    ? node.entity_id.slice('shorts-shelf-item-'.length)
    : node.entity_id
  const videoId = node.on_tap_endpoint?.payload?.videoId || node.video_id || node.id || rawEntityId
  if (!videoId) return null

  const overlayTitle = extractText(node.overlay_metadata?.primary_text)
  const fallbackA11y = node.accessibility_text?.replace(/,\s*[^,]*views?\s*-\s*play Short$/i, '').trim()
  const title = overlayTitle || fallbackA11y || 'Short'
  const thumbnailUrl =
    pickBestThumbnailUrl(node.thumbnail_view_model?.image ?? node.thumbnail ?? node.thumbnails) ??
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

  return {
    id: videoId,
    title,
    channelName: fallbackChannel?.name?.trim() || 'YouTube',
    channelId: fallbackChannel?.id ?? null,
    publishedText: null,
    thumbnailUrl,
    heroThumbnailUrl: buildHeroThumbnailUrl(videoId, thumbnailUrl),
    description: null
  }
}

function extractAgeFromMetadataRows(
  rows: Array<{ metadata_parts?: Array<{ text?: RawTextLike }> }>
): string | null {
  for (const row of rows.slice(1)) {
    for (const part of row.metadata_parts ?? []) {
      const text = extractText(part.text)
      if (!text) continue
      if (/\bviews?\b|\bAufrufe\b/i.test(text)) continue
      if (/\bago\b|\bvor\b|streamed|premiered/i.test(text)) {
        return text
      }
    }
  }
  return null
}

/**
 * Maps a YouTube TV `tileRenderer` node (used in fallback topic shelves) to a plain video card.
 * Filters out non-video playlist/mix cards whose artwork isn't 16:9 video frames.
 */
export function mapTvTileToCard(tile: RawTvTileRenderer): VideoCardItem | null {
  if (tile.contentType && tile.contentType === 'TILE_CONTENT_TYPE_PLAYLIST') {
    return null
  }
  const videoId = tile.onSelectCommand?.watchEndpoint?.videoId || tile.contentId
  if (!videoId || videoId.startsWith('PL') || videoId.startsWith('VL')) return null

  const meta = tile.metadata?.tileMetadataRenderer
  const title = extractText(meta?.title)
  if (!title) return null

  const lineTexts = (meta?.lines ?? [])
    .map((line) =>
      (line.lineRenderer?.items ?? [])
        .map((item) => extractText(item.lineItemRenderer?.text))
        .filter((s) => s.length > 0 && !/^\d[\d.,KMB\s]*views?$/i.test(s))
    )
    .filter((parts) => parts.length > 0)

  const channelName = lineTexts[0]?.[0] ?? 'YouTube'
  let publishedText: string | null = null
  for (const parts of lineTexts.slice(1)) {
    const candidate = parts.find((p) => /\bago\b|\bvor\b|\d+[hdwmy]\b/i.test(p))
    if (candidate) {
      publishedText = candidate
      break
    }
  }

  const thumbnailUrl =
    pickBestThumbnailUrl(tile.header?.tileHeaderRenderer?.thumbnail?.thumbnails) ??
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

  return {
    id: videoId,
    title,
    channelName,
    channelId: null,
    publishedText,
    thumbnailUrl,
    heroThumbnailUrl: buildHeroThumbnailUrl(videoId, thumbnailUrl),
    description: null
  }
}

export interface RawMusicNode {
  type?: string
  id?: string
  video_id?: string
  title?: RawTextLike | string
  name?: RawTextLike | string
  subtitle?: RawTextLike | string
  authors?: Array<{ name?: string; channel_id?: string }>
  artists?: Array<{ name?: string; channel_id?: string }>
  author?: { name?: string; channel_id?: string }
  album?: { id?: string; name?: string }
  thumbnails?: RawThumbnailLike[]
  thumbnail?: RawThumbnailLike[] | { contents?: RawThumbnailLike[] }
  item_type?: string
  duration?: { text?: string; seconds?: number }
  endpoint?: {
    payload?: {
      videoId?: string
      browseId?: string
      playlistId?: string
    }
  }
}

export function mapMusicNodeToItem(
  node: RawMusicNode,
  fallback?: { thumbnailUrl?: string; artistName?: string; artistId?: string | null }
): MusicItem | null {
  const title = extractText(node.title ?? node.name)
  if (!title) return null

  const thumbs = Array.isArray(node.thumbnails)
    ? node.thumbnails
    : Array.isArray(node.thumbnail)
      ? node.thumbnail
      : node.thumbnail?.contents
  const thumbnailUrl = pickBestThumbnailUrl(thumbs) ?? fallback?.thumbnailUrl ?? ''

  const artistsList = node.artists ?? node.authors ?? (node.author ? [node.author] : [])
  const artistNames = artistsList
    .map((a) => a.name?.trim())
    .filter((n): n is string => Boolean(n))
  const firstArtistId = artistsList.find((a) => a.channel_id)?.channel_id ?? fallback?.artistId ?? null
  const subtitle =
    extractText(node.subtitle) || artistNames.join(', ') || fallback?.artistName || 'YouTube Music'
  const artistName =
    artistNames[0] || fallback?.artistName || subtitle.split('•')[0]?.trim() || 'YouTube Music'

  const browseId = node.endpoint?.payload?.browseId
  const videoId = node.video_id || node.endpoint?.payload?.videoId

  if (
    browseId &&
    (browseId.startsWith('VL') ||
      browseId.startsWith('MPRE') ||
      node.item_type === 'playlist' ||
      node.item_type === 'album')
  ) {
    return {
      id: browseId,
      kind: browseId.startsWith('MPRE') || node.item_type === 'album' ? 'album' : 'playlist',
      title,
      subtitle,
      artistName,
      artistId: firstArtistId,
      thumbnailUrl,
      playlistId: browseId
    }
  }

  const resolvedId = videoId || node.id
  if (!resolvedId) return null

  if (node.item_type === 'album' || resolvedId.startsWith('MPRE')) {
    return {
      id: resolvedId,
      kind: 'album',
      title,
      subtitle,
      artistName,
      artistId: firstArtistId,
      thumbnailUrl,
      playlistId: resolvedId
    }
  }

  const kind = node.item_type === 'video' ? 'video' : 'song'
  return {
    id: resolvedId,
    kind,
    title,
    subtitle,
    artistName,
    artistId: firstArtistId,
    albumId: node.album?.id ?? null,
    albumTitle: node.album?.name ?? null,
    thumbnailUrl: thumbnailUrl || `https://i.ytimg.com/vi/${resolvedId}/hqdefault.jpg`,
    playlistId: node.endpoint?.payload?.playlistId ?? null,
    durationSeconds: node.duration?.seconds,
    durationText: node.duration?.text ?? null
  }
}

/**
 * Parses standard `[mm:ss.xx]` / `[mm:ss.xxx]` LRC lyrics strings into sorted timeline cues.
 */
export function parseLrcLyrics(rawLrc: string | null | undefined): SyncedLyricLine[] {
  if (!rawLrc) return []
  const lines: SyncedLyricLine[] = []
  const tagRe = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g

  for (const rawLine of rawLrc.split(/\r?\n/)) {
    const timestamps: number[] = []
    tagRe.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = tagRe.exec(rawLine)) !== null) {
      const mins = Number(match[1] ?? 0)
      const secs = Number(match[2] ?? 0)
      const fracRaw = match[3] ?? '0'
      const ms = Number(fracRaw.padEnd(3, '0').slice(0, 3))
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(ms)) {
        timestamps.push((mins * 60 + secs) * 1000 + ms)
      }
    }
    if (timestamps.length === 0) continue
    const text = rawLine.replace(tagRe, '').trim()
    for (const timeMs of timestamps) {
      lines.push({ timeMs, text: text || '♪' })
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs)
}

export function normalizePlaylistId(rawId: string | null | undefined): string | null {
  const trimmed = rawId?.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('VL') && trimmed.length > 2) return trimmed.slice(2)
  return trimmed
}

export function mapPlaylistSummary(node: {
  id?: string
  content_id?: string
  title?: RawTextLike
  author?: { name?: string }
  thumbnails?: RawThumbnailLike[]
  endpoint?: { payload?: { browseId?: string } }
  content_image?: {
    primary_thumbnail?: { image?: RawThumbnailLike[] }
    image?: RawThumbnailLike[]
  }
  metadata?: {
    title?: RawTextLike
    metadata?: {
      metadata_rows?: Array<{
        metadata_parts?: Array<{
          text?: RawTextLike
        }>
      }>
    } | null
  } | null
}): PlaylistSummary | null {
  const id = normalizePlaylistId(node.content_id || node.id || node.endpoint?.payload?.browseId)
  const title = extractText(node.metadata?.title ?? node.title)
  if (!id || !title) return null
  const thumbs =
    node.thumbnails ??
    node.content_image?.primary_thumbnail?.image ??
    node.content_image?.image
  const thumbnailUrl = pickBestThumbnailUrl(thumbs) ?? ''
  const lockupMeta = (node.metadata?.metadata?.metadata_rows ?? [])
    .flatMap((row) => row.metadata_parts ?? [])
    .map((part) => extractText(part.text))
    .filter((s) => s.length > 0 && !/view full playlist/i.test(s))
    .slice(0, 2)
    .join(' · ')
  return {
    id,
    title,
    subtitle: node.author?.name?.trim() || lockupMeta || 'Playlist',
    thumbnailUrl
  }
}

/**
 * Maps a YouTube TV `tileRenderer` entry (from library / playlist aggregation browse pages)
 * into a playlist summary, rejecting channels, system pages (`FE*`), and plain video tiles.
 */
export function mapTvTileToPlaylist(tile: RawTvTileRenderer): PlaylistSummary | null {
  const browseId = tile.onSelectCommand?.browseEndpoint?.browseId
  const watchPlaylistId = tile.onSelectCommand?.watchPlaylistEndpoint?.playlistId
  const isPlaylistTile =
    tile.contentType === 'TILE_CONTENT_TYPE_PLAYLIST' ||
    Boolean(browseId?.startsWith('VL')) ||
    (tile.contentType !== 'TILE_CONTENT_TYPE_VIDEO' && Boolean(watchPlaylistId))

  if (!isPlaylistTile) return null
  if (!browseId?.startsWith('VL') && tile.contentType !== 'TILE_CONTENT_TYPE_PLAYLIST') {
    if (tile.onSelectCommand?.watchEndpoint?.videoId && !watchPlaylistId) return null
  }

  const id = normalizePlaylistId(
    (browseId?.startsWith('VL') ? browseId : undefined) ||
      watchPlaylistId ||
      tile.contentId ||
      tile.onSelectCommand?.watchEndpoint?.playlistId
  )
  if (!id || id.startsWith('FE') || id.startsWith('UC')) return null

  const meta = tile.metadata?.tileMetadataRenderer
  const title = extractText(meta?.title)
  if (!title) return null

  const lineParts = (meta?.lines ?? [])
    .flatMap((line) => line.lineRenderer?.items ?? [])
    .map((item) => extractText(item.lineItemRenderer?.text))
    .filter((s) => s.length > 0)
    .slice(0, 2)

  return {
    id,
    title,
    subtitle: lineParts.join(' · ') || 'Playlist',
    thumbnailUrl: pickBestThumbnailUrl(tile.header?.tileHeaderRenderer?.thumbnail?.thumbnails) ?? ''
  }
}

export function formatSubtitleLine(channelName: string, publishedText: string | null): string {
  if (!publishedText) return channelName
  return `${channelName} · ${publishedText}`
}
