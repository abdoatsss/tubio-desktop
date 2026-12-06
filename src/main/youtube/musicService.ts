import type { Innertube } from 'youtubei.js'
import {
  extractText,
  mapMusicNodeToItem,
  parseLrcLyrics,
  pickBestThumbnailUrl,
  type RawMusicNode,
  type RawThumbnailLike
} from '@shared/feedMapper'
import type {
  MusicAlbumResult,
  MusicArtistPageData,
  MusicArtistSection,
  MusicArtistSummary,
  MusicExploreResult,
  MusicHomeResult,
  MusicItem,
  MusicLyricsData,
  MusicMoodCategory,
  MusicPlaylistResult,
  MusicSearchResult,
  MusicSection,
  MusicTrackContext
} from '@shared/types'
import { extractTvSubscribeState } from './browseService'

export async function fetchMusicHome(innertube: Innertube): Promise<MusicHomeResult> {
  let feed = await innertube.music.getHomeFeed()
  const rawSections: unknown[] = [...(feed.sections ?? [])]
  // The first page only has a few shelves; pull a couple of continuations like the real app.
  for (let page = 0; page < 3 && feed.has_continuation; page++) {
    try {
      feed = await feed.getContinuation()
      rawSections.push(...(feed.sections ?? []))
    } catch {
      break
    }
  }
  const sections: MusicSection[] = []

  for (const section of rawSections) {
    const raw = section as unknown as {
      header?: { title?: { toString?: () => string } }
      title?: { toString?: () => string }
      contents?: RawMusicNode[]
    }
    const title = extractText(raw.header?.title ?? raw.title) || 'YouTube Music'
    const items = (raw.contents ?? [])
      .map((n) => mapMusicNodeToItem(n))
      .filter((item): item is MusicItem => item !== null)
    if (items.length > 0) {
      sections.push({
        id: `music-${sections.length}`,
        title,
        items
      })
    }
  }

  const allSongs = sections
    .flatMap((s) => s.items)
    .filter((i) => i.kind === 'song' || i.kind === 'video')
  const quickPickSeen = new Set<string>()
  const quickPicks = allSongs
    .filter((i) => (quickPickSeen.has(i.id) ? false : (quickPickSeen.add(i.id), true)))
    .slice(0, 12)

  return {
    sections,
    quickPicks,
    fetchedAt: Date.now()
  }
}

function argbIntToHex(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const rgb = (value >>> 0).toString(16).padStart(8, '0').slice(2)
  return `#${rgb}`
}

export async function fetchMusicExplore(innertube: Innertube): Promise<MusicExploreResult> {
  const explore = await innertube.music.getExplore()
  const newReleases: MusicItem[] = []
  const trending: MusicItem[] = []
  const newVideos: MusicItem[] = []
  const moods: MusicMoodCategory[] = []

  for (const section of explore.sections ?? []) {
    const raw = section as unknown as {
      header?: { title?: { toString?: () => string; text?: string } }
      title?: { toString?: () => string; text?: string }
      contents?: Array<
        RawMusicNode & {
          button_text?: string
          stripe_color?: number
          endpoint?: { payload?: { browseId?: string; params?: string } }
        }
      >
    }
    const sectionTitle = extractText(raw.header?.title ?? raw.title).toLowerCase()
    const contents = raw.contents ?? []

    if (contents[0]?.type === 'MusicNavigationButton' || sectionTitle.includes('mood')) {
      for (const btn of contents) {
        const label = btn.button_text?.trim()
        const browseId = btn.endpoint?.payload?.browseId
        const params = btn.endpoint?.payload?.params ?? ''
        if (!label || !browseId) continue
        moods.push({
          id: `${browseId}:${params}`,
          title: label,
          params,
          accentColor: argbIntToHex(btn.stripe_color)
        })
      }
      continue
    }

    if (sectionTitle.includes('album') || sectionTitle.includes('release')) {
      for (const node of contents) {
        const mapped = mapMusicNodeToItem({ ...node, item_type: 'album' })
        if (mapped) newReleases.push(mapped)
      }
      continue
    }

    if (sectionTitle.includes('video')) {
      for (const node of contents) {
        const mapped = mapMusicNodeToItem({ ...node, item_type: 'video' })
        if (mapped) newVideos.push(mapped)
      }
      continue
    }

    if (sectionTitle.includes('trending') || sectionTitle.includes('chart')) {
      for (const node of contents) {
        const mapped = mapMusicNodeToItem(node)
        if (mapped) trending.push(mapped)
      }
    }
  }

  return { newReleases, trending, newVideos, moods }
}

export async function fetchMusicMoodCategory(
  innertube: Innertube,
  req: { browseId: string; params: string; title: string }
): Promise<MusicPlaylistResult> {
  const res = (await innertube.actions.execute('/browse', {
    browseId: req.browseId,
    params: req.params,
    client: 'YTMUSIC',
    parse: true
  })) as unknown as {
    contents_memo?: {
      get?: (key: string) => RawMusicNode[] | undefined
    }
  }

  const twoRows = res.contents_memo?.get?.('MusicTwoRowItem') ?? []
  const listItems = res.contents_memo?.get?.('MusicResponsiveListItem') ?? []
  const seen = new Set<string>()
  const tracks: MusicItem[] = []

  for (const node of [...twoRows, ...listItems]) {
    const mapped = mapMusicNodeToItem(node)
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id)
      tracks.push(mapped)
    }
  }

  return {
    id: `${req.browseId}:${req.params}`,
    title: req.title,
    subtitle: `${tracks.length} mixes & tracks`,
    thumbnailUrl: tracks[0]?.thumbnailUrl ?? '',
    tracks
  }
}

export async function fetchMusicAlbum(
  innertube: Innertube,
  albumId: string
): Promise<MusicAlbumResult> {
  const album = await innertube.music.getAlbum(albumId)
  const header = album.header as unknown as {
    title?: { toString?: () => string; text?: string }
    subtitle?: { toString?: () => string; text?: string }
    strapline_text_one?: { toString?: () => string; text?: string }
    author?: { name?: string; channel_id?: string }
    year?: string
    thumbnails?: RawThumbnailLike[]
    thumbnail?: { contents?: RawThumbnailLike[] }
  }
  const title = extractText(header?.title) || 'Album'
  const subtitle = extractText(header?.subtitle) || 'Album'
  const artistName =
    header?.author?.name?.trim() || extractText(header?.strapline_text_one) || 'YouTube Music'
  const artistId = header?.author?.channel_id ?? null
  const year = header?.year ?? (subtitle.match(/\b(19|20)\d{2}\b/)?.[0] ?? null)
  const coverUrl =
    pickBestThumbnailUrl(header?.thumbnail?.contents ?? header?.thumbnails) ?? ''

  const tracks = ((album.contents ?? []) as unknown as RawMusicNode[])
    .map((node) =>
      mapMusicNodeToItem(
        { ...node, item_type: 'song' },
        { thumbnailUrl: coverUrl, artistName, artistId }
      )
    )
    .filter((item): item is MusicItem => item !== null)

  return {
    id: albumId,
    title,
    subtitle,
    artistName,
    artistId,
    year,
    thumbnailUrl: coverUrl || tracks[0]?.thumbnailUrl || '',
    tracks
  }
}

export async function fetchMusicArtist(
  publicClient: Innertube,
  artistId: string,
  signedInClient?: Innertube
): Promise<MusicArtistPageData> {
  const artist = await publicClient.music.getArtist(artistId)
  const header = artist.header as unknown as {
    title?: { toString?: () => string; text?: string }
    description?: { toString?: () => string; text?: string }
    thumbnails?: RawThumbnailLike[]
    thumbnail?: { contents?: RawThumbnailLike[] }
    subscription_button?: {
      channel_id?: string
      subscribed?: boolean
      subscribe_accessibility_label?: string
    }
  }

  const channelId = header?.subscription_button?.channel_id ?? artistId
  let isSubscribed = Boolean(header?.subscription_button?.subscribed)

  if (signedInClient?.session.logged_in) {
    try {
      const tvRes = await signedInClient.actions.execute('/browse', {
        browseId: channelId,
        client: 'TV'
      })
      const subState = extractTvSubscribeState(tvRes.data)
      if (subState) isSubscribed = subState.subscribed
    } catch {
      // Keep default subscription status
    }
  }

  const name = extractText(header?.title) || 'Artist'
  const avatarUrl =
    pickBestThumbnailUrl(header?.thumbnail?.contents ?? header?.thumbnails) ?? ''
  const subscriberMatch = header?.subscription_button?.subscribe_accessibility_label?.match(
    /([\d.,]+\s*(?:thousand|million|billion|[KMB])?)/i
  )?.[1]

  const topSongs: MusicItem[] = []
  const sections: MusicArtistSection[] = []

  for (const rawSection of artist.sections ?? []) {
    const sec = rawSection as unknown as {
      header?: { title?: { toString?: () => string; text?: string } }
      title?: { toString?: () => string; text?: string }
      contents?: Array<
        RawMusicNode & {
          name?: string
          subscribers?: string
        }
      >
    }
    const secTitle = extractText(sec.header?.title ?? sec.title) || 'Songs'
    const lowerTitle = secTitle.toLowerCase()
    const contents = sec.contents ?? []

    if (lowerTitle.includes('fans might also like') || lowerTitle.includes('similar')) {
      const relatedArtists: MusicArtistSummary[] = contents
        .map((node): MusicArtistSummary | null => {
          const id = node.endpoint?.payload?.browseId || node.id
          const artistTitle = extractText(node.title ?? node.name)
          if (!id || !artistTitle) return null
          const thumbs = Array.isArray(node.thumbnails)
            ? node.thumbnails
            : node.thumbnail && !Array.isArray(node.thumbnail)
              ? node.thumbnail.contents
              : undefined
          return {
            id,
            name: artistTitle,
            subtitle: extractText(node.subtitle) || node.subscribers || 'Artist',
            thumbnailUrl: pickBestThumbnailUrl(thumbs) ?? ''
          }
        })
        .filter((a): a is MusicArtistSummary => a !== null)

      if (relatedArtists.length > 0) {
        sections.push({ title: secTitle, items: [], relatedArtists })
      }
      continue
    }

    const forcedKind = lowerTitle.includes('album') || lowerTitle.includes('single')
      ? 'album'
      : lowerTitle.includes('video') || lowerTitle.includes('live')
        ? 'video'
        : lowerTitle.includes('playlist') || lowerTitle.includes('featured')
          ? 'playlist'
          : 'song'

    const items = contents
      .map((node) =>
        mapMusicNodeToItem(
          { ...node, item_type: forcedKind },
          { artistName: name, artistId: channelId }
        )
      )
      .filter((item): item is MusicItem => item !== null)

    if (topSongs.length === 0 && forcedKind === 'song' && items.length > 0) {
      topSongs.push(...items)
    } else if (items.length > 0) {
      sections.push({ title: secTitle, items, relatedArtists: [] })
    }
  }

  return {
    id: artistId,
    channelId,
    name,
    description: extractText(header?.description) || null,
    subscriberText: subscriberMatch ? `${subscriberMatch} subscribers` : null,
    avatarUrl,
    bannerUrl: avatarUrl || null,
    isSubscribed,
    topSongs,
    sections
  }
}

export async function searchMusicDetailed(
  innertube: Innertube,
  query: string
): Promise<MusicSearchResult> {
  const [songsRes, videosRes, albumsRes, artistsRes, playlistsRes] = await Promise.all([
    innertube.music.search(query, { type: 'song' }).catch(() => null),
    innertube.music.search(query, { type: 'video' }).catch(() => null),
    innertube.music.search(query, { type: 'album' }).catch(() => null),
    innertube.music.search(query, { type: 'artist' }).catch(() => null),
    innertube.music.search(query, { type: 'playlist' }).catch(() => null)
  ])

  const readShelf = (res: { contents?: unknown[] } | null): RawMusicNode[] => {
    const out: RawMusicNode[] = []
    for (const block of res?.contents ?? []) {
      const shelf = block as { contents?: RawMusicNode[] }
      for (const node of shelf.contents ?? []) out.push(node)
    }
    return out
  }

  const songs = readShelf(songsRes)
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'song' }))
    .filter((i): i is MusicItem => i !== null)
    .slice(0, 20)

  const videos = readShelf(videosRes)
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'video' }))
    .filter((i): i is MusicItem => i !== null)
    .slice(0, 16)

  const albums = readShelf(albumsRes)
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'album' }))
    .filter((i): i is MusicItem => i !== null)
    .slice(0, 16)

  const playlists = readShelf(playlistsRes)
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'playlist' }))
    .filter((i): i is MusicItem => i !== null)
    .slice(0, 16)

  const artists: MusicArtistSummary[] = readShelf(artistsRes)
    .map((node): MusicArtistSummary | null => {
      const id = node.endpoint?.payload?.browseId || node.id
      const name = extractText(node.name ?? node.title)
      if (!id || !name) return null
      const thumbs = Array.isArray(node.thumbnails)
        ? node.thumbnails
        : node.thumbnail && !Array.isArray(node.thumbnail)
          ? node.thumbnail.contents
          : undefined
      return {
        id,
        name,
        subtitle: extractText(node.subtitle) || 'Artist',
        thumbnailUrl: pickBestThumbnailUrl(thumbs) ?? ''
      }
    })
    .filter((a): a is MusicArtistSummary => a !== null)
    .slice(0, 12)

  return { query, songs, videos, albums, artists, playlists }
}

export async function fetchMusicRadioQueue(
  innertube: Innertube,
  videoId: string
): Promise<MusicItem[]> {
  const panel = await innertube.music.getUpNext(videoId, true)
  return ((panel?.contents ?? []) as unknown as RawMusicNode[])
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'song' }))
    .filter((item): item is MusicItem => item !== null)
    .slice(0, 25)
}

export async function searchMusicContent(
  innertube: Innertube,
  query: string
): Promise<MusicSection[]> {
  const [songsRes, videosRes] = await Promise.all([
    innertube.music.search(query, { type: 'song' }).catch(() => null),
    innertube.music.search(query, { type: 'video' }).catch(() => null)
  ])

  const sections: MusicSection[] = []

  const extractShelfItems = (
    res: { contents?: unknown[] } | null,
    forcedKind: 'song' | 'video'
  ): MusicItem[] => {
    if (!res?.contents) return []
    const items: MusicItem[] = []
    for (const block of res.contents) {
      const shelf = block as { contents?: RawMusicNode[] }
      for (const node of shelf.contents ?? []) {
        const mapped = mapMusicNodeToItem({ ...node, item_type: forcedKind })
        if (mapped) items.push(mapped)
      }
    }
    return items
  }

  const songs = extractShelfItems(songsRes, 'song')
  const videos = extractShelfItems(videosRes, 'video')

  if (songs.length > 0) {
    sections.push({ id: 'music-search-songs', title: 'Songs', items: songs.slice(0, 16) })
  }
  if (videos.length > 0) {
    sections.push({ id: 'music-search-videos', title: 'Music Videos', items: videos.slice(0, 16) })
  }

  return sections
}

export async function fetchMusicPlaylist(
  innertube: Innertube,
  playlistId: string
): Promise<MusicPlaylistResult> {
  const cleanId = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
  const pl = await innertube.music.getPlaylist(cleanId)
  const header = pl.header as unknown as {
    title?: { toString?: () => string }
    subtitle?: { toString?: () => string }
    thumbnails?: RawThumbnailLike[]
    thumbnail?: { contents?: RawThumbnailLike[] }
  }
  const tracks = ((pl.items ?? []) as unknown as RawMusicNode[])
    .map((node) => mapMusicNodeToItem({ ...node, item_type: 'song' }))
    .filter((item): item is MusicItem => item !== null)

  const headerThumbs = header?.thumbnails ?? header?.thumbnail?.contents
  return {
    id: playlistId,
    title: extractText(header?.title) || 'Playlist',
    subtitle: extractText(header?.subtitle) || `${tracks.length} tracks`,
    thumbnailUrl: pickBestThumbnailUrl(headerThumbs) ?? tracks[0]?.thumbnailUrl ?? '',
    tracks
  }
}

async function fetchSyncedLyricsForTrack(
  innertube: Innertube,
  track: MusicItem
): Promise<MusicLyricsData> {
  const cleanTitle = track.title
    .replace(/\s*\((?:official|lyric|audio|music\s+video|explicit|remaster[^)]*)[^)]*\)/gi, '')
    .trim()
  const cleanArtist = track.artistName.replace(/\s*-\s*Topic$/i, '').trim()

  const fetchLrcLib = async (): Promise<{ synced?: string; plain?: string } | null> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3500)
    try {
      const url = new URL('https://lrclib.net/api/get')
      url.searchParams.set('track_name', cleanTitle || track.title)
      if (cleanArtist && cleanArtist !== 'YouTube Music') {
        url.searchParams.set('artist_name', cleanArtist)
      }
      if (track.durationSeconds && track.durationSeconds > 0) {
        url.searchParams.set('duration', String(Math.round(track.durationSeconds)))
      }
      const res = await fetch(url, { signal: controller.signal })
      if (res.ok) {
        const json = (await res.json()) as { syncedLyrics?: string | null; plainLyrics?: string | null }
        if (json.syncedLyrics || json.plainLyrics) {
          return { synced: json.syncedLyrics ?? undefined, plain: json.plainLyrics ?? undefined }
        }
      }

      const searchUrl = new URL('https://lrclib.net/api/search')
      searchUrl.searchParams.set(
        'q',
        `${cleanTitle || track.title} ${cleanArtist !== 'YouTube Music' ? cleanArtist : ''}`.trim()
      )
      const searchRes = await fetch(searchUrl, { signal: controller.signal })
      if (!searchRes.ok) return null
      const hits = (await searchRes.json()) as Array<{
        syncedLyrics?: string | null
        plainLyrics?: string | null
      }>
      const syncedHit = hits.find((h) => Boolean(h.syncedLyrics))
      const firstHit = syncedHit ?? hits[0]
      if (!firstHit) return null
      return {
        synced: firstHit.syncedLyrics ?? undefined,
        plain: firstHit.plainLyrics ?? undefined
      }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  const [lrcHit, ytLyrics] = await Promise.all([
    fetchLrcLib(),
    innertube.music.getLyrics(track.id).catch(() => null)
  ])

  const ytPlain =
    ytLyrics && 'description' in ytLyrics
      ? extractText(ytLyrics.description as unknown as Parameters<typeof extractText>[0]) || null
      : null

  if (lrcHit?.synced) {
    const syncedLines = parseLrcLyrics(lrcHit.synced)
    if (syncedLines.length > 0) {
      return {
        source: 'lrclib-synced',
        syncedLines,
        plainText: lrcHit.plain ?? ytPlain ?? syncedLines.map((l) => l.text).join('\n')
      }
    }
  }

  if (lrcHit?.plain) {
    return { source: 'lrclib-plain', syncedLines: [], plainText: lrcHit.plain }
  }

  if (ytPlain) {
    return { source: 'youtube', syncedLines: [], plainText: ytPlain }
  }

  return { source: 'none', syncedLines: [], plainText: null }
}

export async function loadMusicTrackContext(
  innertube: Innertube,
  track: MusicItem
): Promise<MusicTrackContext> {
  const [vrInfo, lyricsData, upNextResult] = await Promise.all([
    innertube.getBasicInfo(track.id, { client: 'ANDROID_VR' }).catch(() => null),
    fetchSyncedLyricsForTrack(innertube, track),
    innertube.music.getUpNext(track.id, true).catch(() => null)
  ])

  const audioFormats = (vrInfo?.streaming_data?.adaptive_formats ?? [])
    .filter((f) => !f.has_video && f.has_audio && Boolean(f.url))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))

  const preferredAudio =
    audioFormats.find((f) => f.mime_type.includes('webm')) ?? audioFormats[0]

  const upNext: MusicItem[] = ((upNextResult?.contents ?? []) as unknown as RawMusicNode[])
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'song' }))
    .filter((item): item is MusicItem => item !== null && item.id !== track.id)
    .slice(0, 20)

  const detailsAuthorId = (vrInfo?.basic_info as { channel_id?: string } | undefined)?.channel_id
  const authorName = (vrInfo?.basic_info as { author?: string } | undefined)?.author ?? ''
  const isTopicTrack = authorName.endsWith('- Topic')

  return {
    track: {
      ...track,
      artistId: track.artistId ?? detailsAuthorId ?? null,
      durationSeconds: vrInfo?.basic_info.duration ?? track.durationSeconds
    },
    audioStreamUrl: preferredAudio?.url ?? null,
    // Audio tracks ("- Topic") still carry static-image mp4 streams, so only reuse
    // current ID if the item was opened explicitly as a non-Topic music video.
    videoCounterpartId: track.kind === 'video' && !isTopicTrack ? track.id : null,
    lyrics: lyricsData.plainText,
    lyricsData,
    upNext
  }
}

export async function resolveMusicVideoCounterpart(
  innertube: Innertube,
  title: string,
  artist: string,
  currentId: string
): Promise<string> {
  const cleanTitle = title
    .replace(/\s*\((?:official|lyric|audio|explicit|remaster[^)]*)[^)]*\)/gi, '')
    .trim()
  const cleanArtist = artist.replace(/\s*-\s*Topic$/i, '').trim()
  const baseQuery = `${cleanTitle || title} ${cleanArtist !== 'YouTube Music' ? cleanArtist : ''}`.trim()

  interface VideoCandidate {
    id: string
    title: string
    channel: string
    score: number
  }

  const candidates: VideoCandidate[] = []
  const scoreCandidate = (id: string, itemTitle: string, channel: string, fromMusic: boolean): void => {
    if (!id || id === currentId) return
    const tLower = itemTitle.toLowerCase()
    const cLower = channel.toLowerCase()
    const artistLower = cleanArtist.toLowerCase()
    const titleLower = (cleanTitle || title).toLowerCase()

    let score = fromMusic ? 12 : 6
    if (cLower.endsWith('- topic')) score -= 60
    if (/\b(?:official\s*)?(?:audio|lyric\s*video)\b/.test(tLower)) score -= 18
    if (/\b(?:official\s*music\s*video|music\s*video|official\s*video)\b/.test(tLower)) score += 35
    else if (/\bvisualizer\b/.test(tLower)) score += 22
    if (tLower.includes(titleLower)) score += 16
    if (artistLower && (cLower.includes(artistLower) || tLower.includes(artistLower))) score += 18
    candidates.push({ id, title: itemTitle, channel, score })
  }

  const [musicVideosRes, ytSearchRes] = await Promise.all([
    innertube.music.search(baseQuery, { type: 'video' }).catch(() => null),
    innertube.search(`${baseQuery} official music video`).catch(() => null)
  ])

  for (const block of musicVideosRes?.contents ?? []) {
    const shelf = block as { contents?: RawMusicNode[] }
    for (const node of shelf.contents ?? []) {
      const mapped = mapMusicNodeToItem({ ...node, item_type: 'video' })
      if (mapped?.id) scoreCandidate(mapped.id, mapped.title, mapped.artistName, true)
    }
  }

  for (const rawVideo of ytSearchRes?.videos ?? []) {
    const raw = rawVideo as unknown as {
      video_id?: string
      content_id?: string
      id?: string
      title?: { text?: string; toString?: () => string }
      author?: { name?: string }
      metadata?: {
        title?: { text?: string; toString?: () => string }
        metadata?: {
          metadata_rows?: Array<{
            metadata_parts?: Array<{ text?: { text?: string; toString?: () => string } }>
          }>
        }
      }
    }
    const id = raw.video_id || raw.content_id || raw.id
    const itemTitle = extractText(raw.metadata?.title ?? raw.title)
    const ch =
      raw.author?.name ||
      extractText(raw.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text) ||
      ''
    if (id && itemTitle) scoreCandidate(id, itemTitle, ch, false)
  }

  candidates.sort((a, b) => b.score - a.score)
  const best = candidates.find((c) => c.score > -10)
  return best?.id ?? currentId
}
