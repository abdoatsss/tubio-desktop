import type { Innertube } from 'youtubei.js'
import {
  extractText,
  mapMusicNodeToItem,
  pickBestThumbnailUrl,
  type RawMusicNode,
  type RawThumbnailLike
} from '@shared/feedMapper'
import type {
  MusicHomeResult,
  MusicItem,
  MusicPlaylistResult,
  MusicSection,
  MusicTrackContext
} from '@shared/types'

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
      .map(mapMusicNodeToItem)
      .filter((item): item is MusicItem => item !== null)
    if (items.length > 0) {
      sections.push({
        id: `music-${sections.length}`,
        title,
        items
      })
    }
  }

  return {
    sections,
    fetchedAt: Date.now()
  }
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

export async function loadMusicTrackContext(
  innertube: Innertube,
  track: MusicItem
): Promise<MusicTrackContext> {
  const [vrInfo, lyricsResult, upNextResult] = await Promise.all([
    innertube.getBasicInfo(track.id, { client: 'ANDROID_VR' }).catch(() => null),
    innertube.music.getLyrics(track.id).catch(() => null),
    innertube.music.getUpNext(track.id).catch(() => null)
  ])

  const audioFormats = (vrInfo?.streaming_data?.adaptive_formats ?? [])
    .filter((f) => !f.has_video && f.has_audio && Boolean(f.url))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))

  const preferredAudio =
    audioFormats.find((f) => f.mime_type.includes('webm')) ?? audioFormats[0]

  const hasDirectVideo = Boolean(
    vrInfo?.streaming_data?.adaptive_formats?.some((f) => f.has_video && Boolean(f.url))
  )

  const upNext: MusicItem[] = ((upNextResult?.contents ?? []) as unknown as RawMusicNode[])
    .map((n) => mapMusicNodeToItem({ ...n, item_type: 'song' }))
    .filter((item): item is MusicItem => item !== null && item.id !== track.id)
    .slice(0, 15)

  const lyricsText =
    lyricsResult && 'description' in lyricsResult
      ? extractText(lyricsResult.description as unknown as Parameters<typeof extractText>[0]) || null
      : null

  return {
    track: {
      ...track,
      durationSeconds: vrInfo?.basic_info.duration ?? track.durationSeconds
    },
    audioStreamUrl: preferredAudio?.url ?? null,
    videoCounterpartId: hasDirectVideo ? track.id : null,
    lyrics: lyricsText,
    upNext
  }
}

export async function resolveMusicVideoCounterpart(
  innertube: Innertube,
  title: string,
  artist: string,
  currentId: string
): Promise<string> {
  try {
    const query = `${title} ${artist}`.trim()
    const res = await innertube.music.search(query, { type: 'video' })
    for (const block of res.contents ?? []) {
      const shelf = block as { contents?: RawMusicNode[] }
      for (const node of shelf.contents ?? []) {
        const mapped = mapMusicNodeToItem({ ...node, item_type: 'video' })
        if (mapped?.id) return mapped.id
      }
    }
  } catch {
    // Fallback to current ID if search fails
  }
  return currentId
}
