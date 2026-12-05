import type { Innertube } from 'youtubei.js'
import type { MusicItem, MusicSection, VideoCardItem } from '@shared/types'
import { extractTvBrowseSections } from './browseService'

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

export async function fetchPersonalMusicSections(innertube: Innertube): Promise<MusicSection[]> {
  if (!innertube.session.logged_in) return []
  const results = await Promise.all(
    PERSONAL_SHELVES.map(async ({ browseId, title }) => {
      try {
        const res = await innertube.actions.execute('/browse', { browseId, client: 'TV' })
        const sections = extractTvBrowseSections(
          res.data as Parameters<typeof extractTvBrowseSections>[0],
          title
        )
        const seen = new Set<string>()
        const items = sections
          .flatMap((s) => s.items)
          .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
          .slice(0, 30)
          .map(cardToMusicItem)
        return items.length > 0 ? [{ id: `music-me-${browseId}`, title, items }] : []
      } catch {
        return []
      }
    })
  )
  return results.flat()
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
