import type { Innertube } from 'youtubei.js'
import {
  extractText,
  mapFeedNodeToCard,
  mapPlaylistSummary,
  mapTvTileToCard,
  pickBestThumbnailUrl,
  type RawFeedNode,
  type RawThumbnailLike,
  type RawTvTileRenderer
} from '@shared/feedMapper'
import type {
  ChannelPageData,
  ChannelSummary,
  HomeFeedResult,
  HomeFeedSection,
  PlaylistPageData,
  PlaylistSummary,
  SearchResultsData,
  VideoCardItem
} from '@shared/types'

interface RawTvText {
  simpleText?: string
  runs?: Array<{ text?: string }>
}

interface RawTvShelfRenderer {
  title?: RawTvText
  headerRenderer?: {
    shelfHeaderRenderer?: {
      title?: RawTvText
      avatarLockup?: {
        avatarLockupRenderer?: {
          title?: RawTvText
        }
      }
    }
    heroCarouselHeaderRenderer?: {
      header?: {
        shelfHeaderRenderer?: {
          title?: RawTvText
          avatarLockup?: {
            avatarLockupRenderer?: {
              title?: RawTvText
            }
          }
        }
      }
    }
  }
  content?: {
    horizontalListRenderer?: {
      items?: Array<{ tileRenderer?: RawTvTileRenderer }>
    }
    gridRenderer?: {
      items?: Array<{ tileRenderer?: RawTvTileRenderer }>
    }
  }
}

type RawTvSectionEntry = {
  shelfRenderer?: RawTvShelfRenderer
  gridRenderer?: {
    items?: Array<{ tileRenderer?: RawTvTileRenderer }>
  }
}

interface RawTvSurface {
  content?: {
    sectionListRenderer?: { contents?: RawTvSectionEntry[] }
    /** Library pages (liked songs, recently played) hold a bare grid. */
    gridRenderer?: RawTvSectionEntry['gridRenderer']
  }
}

interface RawTvBrowseResponse {
  contents?: {
    tvBrowseRenderer?: {
      content?: {
        /** Subscriptions/library pages wrap the surface in a tab strip ("All", per channel…). */
        tvSecondaryNavRenderer?: {
          sections?: Array<{
            tvSecondaryNavSectionRenderer?: {
              tabs?: Array<{
                tabRenderer?: { selected?: boolean; content?: { tvSurfaceContentRenderer?: RawTvSurface } }
              }>
            }
          }>
        }
        tvSurfaceContentRenderer?: {
          content?: {
            sectionListRenderer?: {
              contents?: Array<{
                shelfRenderer?: RawTvShelfRenderer
                gridRenderer?: {
                  items?: Array<{ tileRenderer?: RawTvTileRenderer }>
                }
              }>
            }
          }
        }
      }
    }
  }
}

function readTvText(val?: RawTvText): string {
  if (!val) return ''
  if (val.simpleText) return val.simpleText.trim()
  if (Array.isArray(val.runs)) return val.runs.map((r) => r.text ?? '').join('').trim()
  return ''
}

function readTvShelfTitle(sr: RawTvShelfRenderer, fallback: string): string {
  return (
    readTvText(sr.headerRenderer?.shelfHeaderRenderer?.avatarLockup?.avatarLockupRenderer?.title) ||
    readTvText(sr.headerRenderer?.shelfHeaderRenderer?.title) ||
    readTvText(
      sr.headerRenderer?.heroCarouselHeaderRenderer?.header?.shelfHeaderRenderer?.avatarLockup
        ?.avatarLockupRenderer?.title
    ) ||
    readTvText(sr.headerRenderer?.heroCarouselHeaderRenderer?.header?.shelfHeaderRenderer?.title) ||
    readTvText(sr.title) ||
    fallback
  )
}

function readTvSurfaceEntries(raw: RawTvBrowseResponse): RawTvSectionEntry[] {
  const content = raw.contents?.tvBrowseRenderer?.content
  const fromSurface = (surface?: RawTvSurface): RawTvSectionEntry[] => {
    const list = surface?.content?.sectionListRenderer?.contents
    if (list?.length) return list
    const grid = surface?.content?.gridRenderer
    return grid?.items?.length ? [{ gridRenderer: grid }] : []
  }
  const direct = fromSurface(content?.tvSurfaceContentRenderer as RawTvSurface | undefined)
  if (direct.length) return direct
  const tabs = (content?.tvSecondaryNavRenderer?.sections ?? []).flatMap(
    (sec) => sec.tvSecondaryNavSectionRenderer?.tabs ?? []
  )
  const withContent = tabs.filter(
    (t) => fromSurface(t.tabRenderer?.content?.tvSurfaceContentRenderer).length > 0
  )
  const tab = withContent.find((t) => t.tabRenderer?.selected) ?? withContent[0]
  return fromSurface(tab?.tabRenderer?.content?.tvSurfaceContentRenderer)
}

export function extractTvBrowseSections(
  raw: RawTvBrowseResponse,
  defaultTitle = 'Recommended'
): HomeFeedSection[] {
  const entries = readTvSurfaceEntries(raw)

  const sections: HomeFeedSection[] = []
  let idx = 0

  for (const entry of entries) {
    if (entry.shelfRenderer) {
      const sr = entry.shelfRenderer
      const ownTitle = readTvShelfTitle(sr, '')
      const title = ownTitle || defaultTitle
      const rawItems = [
        ...(sr.content?.horizontalListRenderer?.items ?? []),
        ...(sr.content?.gridRenderer?.items ?? [])
      ]
      const cards: VideoCardItem[] = []
      const seen = new Set<string>()
      for (const item of rawItems) {
        if (!item.tileRenderer) continue
        const card = mapTvTileToCard(item.tileRenderer)
        if (card && !seen.has(card.id)) {
          seen.add(card.id)
          cards.push(card)
        }
      }
      const previous = sections[sections.length - 1]
      if (!ownTitle && previous && cards.length > 0) {
        // Untitled shelves continue the previous one (e.g. the Subscriptions list is split in chunks).
        const known = new Set(previous.items.map((c) => c.id))
        previous.items.push(...cards.filter((c) => !known.has(c.id)))
        previous.items = previous.items.slice(0, 48)
      } else if (cards.length > 0) {
        sections.push({
          id: `tv-shelf-${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          title,
          items: cards.slice(0, 20)
        })
        idx += 1
      }
    } else if (entry.gridRenderer?.items) {
      const cards: VideoCardItem[] = []
      const seen = new Set<string>()
      for (const item of entry.gridRenderer.items) {
        if (!item.tileRenderer) continue
        const card = mapTvTileToCard(item.tileRenderer)
        if (card && !seen.has(card.id)) {
          seen.add(card.id)
          cards.push(card)
        }
      }
      if (cards.length > 0) {
        sections.push({ id: `tv-grid-${idx}`, title: defaultTitle, items: cards.slice(0, 24) })
        idx += 1
      }
    }
  }

  return sections
}

export async function fetchHomeFeedSections(
  innertube: Innertube,
  isGoogleProfile: boolean,
  guestInnertube?: Innertube
): Promise<HomeFeedResult> {
  if (isGoogleProfile && innertube.session.logged_in) {
    // 1. Prefer TV client /browse when authenticated via Google TV device-flow OAuth2
    //    because YouTube rejects TV OAuth bearer tokens on client=WEB /browse (HTTP 400).
    try {
      const tvRes = await innertube.actions.execute('/browse', {
        browseId: 'FEwhat_to_watch',
        client: 'TV'
      })
      const tvSections = extractTvBrowseSections(tvRes.data as RawTvBrowseResponse, 'For You')
      if (tvSections.length > 0) {
        return {
          source: 'authenticated_home',
          accountSignedIn: true,
          notice: null,
          sections: tvSections,
          fetchedAt: Date.now()
        }
      }
    } catch {
      // Fall through to WEB attempt or explore fallback
    }

    try {
      const feed = await innertube.getHomeFeed()
      const items = mapUniqueFeedVideos(feed.videos as unknown as RawFeedNode[])
      if (items.length > 0) {
        const sections: HomeFeedSection[] = []
        const chunkConfigs = [
          { id: 'recommended', title: 'Featured & Recommended', start: 0, end: 12 },
          { id: 'up-next', title: 'Watch Now', start: 12, end: 24 },
          { id: 'more-picks', title: 'More for You', start: 24, end: 48 }
        ]
        for (const cfg of chunkConfigs) {
          const slice = items.slice(cfg.start, cfg.end)
          if (slice.length > 0) {
            sections.push({ id: cfg.id, title: cfg.title, items: slice })
          }
        }
        return {
          source: 'authenticated_home',
          accountSignedIn: true,
          notice: null,
          sections,
          fetchedAt: Date.now()
        }
      }
    } catch {
      // Fall through cleanly to explore shelves instead of throwing 400
    }
  }

  const fallbackClient = guestInnertube ?? innertube
  const fallbackSections = await fetchTopicShelves(fallbackClient, [
    { browseId: 'FEtopics_music', title: 'Music' },
    { browseId: 'FEtopics_gaming', title: 'Gaming' },
    { browseId: 'FEtopics_sports', title: 'Sports' },
    { browseId: 'FEtopics_news', title: 'News' }
  ])

  return {
    source: fallbackSections.length > 0 ? 'guest_explore_fallback' : 'empty',
    accountSignedIn: innertube.session.logged_in,
    notice: isGoogleProfile
      ? 'Showing featured channels while your personalized YouTube feed is unavailable.'
      : null,
    sections: fallbackSections,
    fetchedAt: Date.now()
  }
}

export async function fetchTopicShelves(
  innertube: Innertube,
  targets: Array<{ browseId: string; title: string }>
): Promise<HomeFeedSection[]> {
  const results = await Promise.all(
    targets.map(async (target) => {
      try {
        const res = await innertube.actions.execute('/browse', {
          browseId: target.browseId,
          client: 'TV'
        })
        const raw = res.data as RawTvBrowseResponse
        const shelves =
          raw.contents?.tvBrowseRenderer?.content?.tvSurfaceContentRenderer?.content
            ?.sectionListRenderer?.contents ?? []

        const collected: VideoCardItem[] = []
        const seen = new Set<string>()
        for (const entry of shelves) {
          const items = entry.shelfRenderer?.content?.horizontalListRenderer?.items ?? []
          for (const item of items) {
            if (!item.tileRenderer) continue
            const card = mapTvTileToCard(item.tileRenderer)
            if (card && !seen.has(card.id)) {
              seen.add(card.id)
              collected.push(card)
            }
          }
          if (collected.length >= 16) break
        }
        if (collected.length === 0) return null
        return { id: target.browseId, title: target.title, items: collected.slice(0, 16) }
      } catch {
        return null
      }
    })
  )

  return results.filter((s): s is HomeFeedSection => s !== null)
}

export async function fetchSubscriptionsSections(
  innertube: Innertube
): Promise<HomeFeedSection[]> {
  if (!innertube.session.logged_in) return []

  try {
    const tvRes = await innertube.actions.execute('/browse', {
      browseId: 'FEsubscriptions',
      client: 'TV'
    })
    const tvSections = extractTvBrowseSections(
      tvRes.data as RawTvBrowseResponse,
      'Latest Uploads'
    )
    if (tvSections.length > 0) return tvSections
  } catch {
    // Fall back to WEB subscriptions attempt
  }

  try {
    const feed = await innertube.getSubscriptionsFeed()
    const items = mapUniqueFeedVideos(feed.videos as unknown as RawFeedNode[])
    if (items.length === 0) return []
    const sections: HomeFeedSection[] = []
    const latest = items.slice(0, 16)
    const earlier = items.slice(16, 40)
    if (latest.length > 0) sections.push({ id: 'subs-latest', title: 'Latest Uploads', items: latest })
    if (earlier.length > 0) sections.push({ id: 'subs-earlier', title: 'Earlier', items: earlier })
    return sections
  } catch {
    return []
  }
}

export async function fetchHistoryVideos(innertube: Innertube): Promise<VideoCardItem[]> {
  if (!innertube.session.logged_in) return []

  try {
    const tvRes = await innertube.actions.execute('/browse', {
      browseId: 'FEhistory',
      client: 'TV'
    })
    const tvSections = extractTvBrowseSections(tvRes.data as RawTvBrowseResponse, 'History')
    const flattened = tvSections.flatMap((s) => s.items)
    if (flattened.length > 0) return flattened
  } catch {
    // Fall back to WEB history attempt
  }

  try {
    const history = await innertube.getHistory()
    return mapUniqueFeedVideos(history.videos as unknown as RawFeedNode[])
  } catch {
    return []
  }
}

export async function fetchUserPlaylists(innertube: Innertube): Promise<PlaylistSummary[]> {
  if (!innertube.session.logged_in) return []
  const mapped: PlaylistSummary[] = [
    {
      id: 'WL',
      title: 'Watch Later',
      subtitle: 'Saved videos',
      thumbnailUrl: ''
    }
  ]
  try {
    const feed = await innertube.getPlaylists()
    const lists = (feed.playlists ?? []) as unknown as Array<Parameters<typeof mapPlaylistSummary>[0]>
    const seen = new Set<string>(['WL'])
    for (const node of lists) {
      const item = mapPlaylistSummary(node)
      if (item && !seen.has(item.id)) {
        seen.add(item.id)
        mapped.push(item)
      }
    }
  } catch {
    // Return Watch Later even if WEB playlist endpoint rejects TV OAuth
  }
  return mapped
}

export async function fetchPlaylistDetail(
  innertube: Innertube,
  playlistId: string
): Promise<PlaylistPageData> {
  const pl = await innertube.getPlaylist(playlistId)
  const items = mapUniqueFeedVideos(pl.items as unknown as RawFeedNode[])
  return {
    id: playlistId,
    title: pl.info.title ?? 'Playlist',
    subtitle: pl.info.author?.name ?? 'YouTube',
    thumbnailUrl: pickBestThumbnailUrl(pl.info.thumbnails) ?? items[0]?.thumbnailUrl ?? null,
    items
  }
}

export async function fetchChannelPage(
  innertube: Innertube,
  channelId: string
): Promise<ChannelPageData> {
  const channel = await innertube.getChannel(channelId)
  const videos = mapUniqueFeedVideos(channel.videos as unknown as RawFeedNode[])
  const meta = channel.metadata as unknown as {
    title?: string
    vanity_channel_url?: string
    description?: string
    avatar?: RawThumbnailLike[]
  }
  const header = channel.header as unknown as {
    banner?: RawThumbnailLike[]
    author?: { name?: string }
    subscribe_button?: { subscribed?: boolean }
  }
  return {
    id: channelId,
    name: meta.title ?? header?.author?.name ?? 'Channel',
    handle: meta.vanity_channel_url ?? null,
    avatarUrl: pickBestThumbnailUrl(meta.avatar) ?? '',
    bannerUrl: pickBestThumbnailUrl(header?.banner) ?? null,
    description: meta.description ?? null,
    isSubscribed: Boolean(header?.subscribe_button?.subscribed),
    videos
  }
}

export async function toggleChannelSubscribe(
  innertube: Innertube,
  channelId: string,
  subscribe: boolean
): Promise<boolean> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to subscribe to channels.')
  }
  if (subscribe) {
    await innertube.interact.subscribe(channelId)
    return true
  }
  await innertube.interact.unsubscribe(channelId)
  return false
}

export async function searchYouTubeContent(
  innertube: Innertube,
  query: string
): Promise<SearchResultsData> {
  const search = await innertube.search(query)
  const videos = mapUniqueFeedVideos(search.videos as unknown as RawFeedNode[])

  const channels: ChannelSummary[] = (search.channels ?? [])
    .map((ch): ChannelSummary | null => {
      const raw = ch as unknown as {
        id?: string
        author?: { id?: string; name?: string; thumbnails?: RawThumbnailLike[] }
        title?: { toString?: () => string }
        subscriber_count?: { toString?: () => string }
        thumbnails?: RawThumbnailLike[]
      }
      const id = raw.id || raw.author?.id
      const name = raw.author?.name || extractText(raw.title)
      if (!id || !name) return null
      return {
        id,
        name,
        handle: null,
        avatarUrl: pickBestThumbnailUrl(raw.thumbnails ?? raw.author?.thumbnails) ?? '',
        subscriberText: extractText(raw.subscriber_count) || null
      }
    })
    .filter((c): c is ChannelSummary => c !== null)
    .slice(0, 10)

  const playlists: PlaylistSummary[] = (search.playlists ?? [])
    .map((pl) => mapPlaylistSummary(pl as unknown as Parameters<typeof mapPlaylistSummary>[0]))
    .filter((p): p is PlaylistSummary => p !== null)
    .slice(0, 10)

  return { query, videos, channels, playlists }
}

export function mapUniqueFeedVideos(nodes: RawFeedNode[]): VideoCardItem[] {
  const seen = new Set<string>()
  const cards: VideoCardItem[] = []
  for (const node of nodes) {
    const card = mapFeedNodeToCard(node)
    if (card && !seen.has(card.id)) {
      seen.add(card.id)
      cards.push(card)
    }
  }
  return cards
}
