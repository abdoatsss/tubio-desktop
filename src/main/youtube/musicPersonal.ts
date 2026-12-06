import type { Innertube } from 'youtubei.js'
import type { MusicItem, MusicLibraryData, MusicSection, VideoCardItem } from '@shared/types'
import { extractTvBrowseSections, fetchUserPlaylists } from './browseService'

/**
 * Personal YouTube Music shelves for a signed-in profile.
 *
 * Tubio signs in with the TV device flow, and those tokens are rejected (HTTP 400) by the
 * YouTube Music web client. The TV client accepts them and exposes the same personal music
 * data the Android TV app uses (see MediaServiceCore MUSIC_BROWSE_ID constants).
 */
const PERSONAL_SHELVES: Array<{ browseId: string; title: string }> = [
  { browseId: 'FEmusic_last_played', title: 'Listen again' },
  { browseId: 'FEmusic_liked_videos', title: 'Liked songs' },
  { browseId: 'FEtopics_music', title: 'Music for you' }
]

async function fetchTvMusicShelfItems(
  innertube: Innertube,
  browseId: string,
  title: string
): Promise<MusicItem[]> {
  try {
    const res = await innertube.actions.execute('/browse', { browseId, client: 'TV' })
    const sections = extractTvBrowseSections(
      res.data as Parameters<typeof extractTvBrowseSections>[0],
      title
    )
    const seen = new Set<string>()
    return sections
      .flatMap((s) => s.items)
      .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
      .slice(0, 40)
      .map(cardToMusicItem)
  } catch {
    return []
  }
}

export async function fetchPersonalMusicSections(innertube: Innertube): Promise<MusicSection[]> {
  if (!innertube.session.logged_in) return []
  const results = await Promise.all(
    PERSONAL_SHELVES.map(async ({ browseId, title }) => {
      const items = await fetchTvMusicShelfItems(innertube, browseId, title)
      return items.length > 0 ? [{ id: `music-me-${browseId}`, title, items: items.slice(0, 30) }] : []
    })
  )
  return results.flat()
}

export async function fetchMusicLibrary(
  signedInClient: Innertube,
  localRecents: MusicItem[]
): Promise<MusicLibraryData> {
  if (!signedInClient.session.logged_in) {
    return {
      likedSongs: [],
      recentlyPlayed: localRecents,
      playlists: [],
      signedIn: false
    }
  }

  const [likedSongs, remoteRecents, playlists] = await Promise.all([
    fetchTvMusicShelfItems(signedInClient, 'FEmusic_liked_videos', 'Liked songs'),
    fetchTvMusicShelfItems(signedInClient, 'FEmusic_last_played', 'Recently played'),
    fetchUserPlaylists(signedInClient).catch(() => [])
  ])

  const seenRecent = new Set<string>()
  const recentlyPlayed = [...localRecents, ...remoteRecents]
    .filter((item) => (seenRecent.has(item.id) ? false : (seenRecent.add(item.id), true)))
    .slice(0, 40)

  return {
    likedSongs,
    recentlyPlayed,
    playlists,
    signedIn: true
  }
}

export async function rateMusicTrackOnYouTube(
  innertube: Innertube,
  videoId: string,
  rating: 'like' | 'dislike' | 'none'
): Promise<void> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to like songs.')
  }
  if (rating === 'like') {
    await innertube.interact.like(videoId)
  } else if (rating === 'dislike') {
    await innertube.interact.dislike(videoId)
  } else {
    await innertube.interact.removeRating(videoId)
  }
}

export function cardToMusicItem(card: VideoCardItem): MusicItem {
  return {
    id: card.id,
    kind: 'song',
    title: card.title,
    subtitle: card.channelName,
    artistName: card.channelName.replace(/\s*-\s*Topic$/i, ''),
    thumbnailUrl: card.thumbnailUrl,
    playlistId: null,
    durationSeconds: card.durationSeconds
  }
}
