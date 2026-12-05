import { randomUUID } from 'crypto'
import type { Innertube } from 'youtubei.js'
import {
  extractText,
  mapFeedNodeToCard,
  mapPlaylistSummary,
  mapShortNodeToCard,
  mapTvTileToCard,
  mapTvTileToPlaylist,
  normalizePlaylistId,
  pickBestThumbnailUrl,
  type RawFeedNode,
  type RawThumbnailLike,
  type RawTvTileRenderer
} from '@shared/feedMapper'
import type {
  ChannelPageData,
  ChannelSortKind,
  ChannelSummary,
  ChannelTabKind,
  ChannelTabPage,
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

interface RawTvTwoColumnRenderer {
  leftColumn?: {
    entityMetadataRenderer?: {
      title?: RawTvText
      bylines?: Array<{
        lineRenderer?: {
          items?: Array<{
            lineItemRenderer?: {
              text?: RawTvText
            }
          }>
        }
      }>
    }
  }
  rightColumn?: {
    playlistVideoListRenderer?: {
      contents?: Array<{ tileRenderer?: RawTvTileRenderer }>
      continuations?: Array<{
        nextContinuationData?: {
          continuation?: string
        }
      }>
    }
  }
}

interface RawTvSurface {
  content?: {
    sectionListRenderer?: { contents?: RawTvSectionEntry[] }
    /** Library pages (liked songs, recently played) hold a bare grid. */
    gridRenderer?: RawTvSectionEntry['gridRenderer']
    twoColumnRenderer?: RawTvTwoColumnRenderer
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
        tvSurfaceContentRenderer?: RawTvSurface
      }
    }
  }
  continuationContents?: {
    playlistVideoListContinuation?: {
      contents?: Array<{ tileRenderer?: RawTvTileRenderer }>
      continuations?: Array<{
        nextContinuationData?: {
          continuation?: string
        }
      }>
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

function collectTvTiles(entries: RawTvSectionEntry[]): RawTvTileRenderer[] {
  const tiles: RawTvTileRenderer[] = []
  for (const entry of entries) {
    const rawItems = entry.shelfRenderer
      ? [
          ...(entry.shelfRenderer.content?.horizontalListRenderer?.items ?? []),
          ...(entry.shelfRenderer.content?.gridRenderer?.items ?? [])
        ]
      : entry.gridRenderer?.items ?? []
    for (const item of rawItems) {
      if (item.tileRenderer) tiles.push(item.tileRenderer)
    }
  }
  return tiles
}

export function extractTvBrowsePlaylists(raw: RawTvBrowseResponse): PlaylistSummary[] {
  const seen = new Set<string>()
  const playlists: PlaylistSummary[] = []
  const addTiles = (tiles: RawTvTileRenderer[]): void => {
    for (const tile of tiles) {
      const mapped = mapTvTileToPlaylist(tile)
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id)
        playlists.push(mapped)
      }
    }
  }

  addTiles(collectTvTiles(readTvSurfaceEntries(raw)))

  if (playlists.length === 0) {
    const tabs = (raw.contents?.tvBrowseRenderer?.content?.tvSecondaryNavRenderer?.sections ?? []).flatMap(
      (sec) => sec.tvSecondaryNavSectionRenderer?.tabs ?? []
    )
    for (const tab of tabs) {
      const surface = tab.tabRenderer?.content?.tvSurfaceContentRenderer
      const list = surface?.content?.sectionListRenderer?.contents ?? []
      const grid = surface?.content?.gridRenderer
      const entries = grid?.items?.length ? [...list, { gridRenderer: grid }] : list
      addTiles(collectTvTiles(entries))
    }
  }

  return playlists
}

export function extractTvPlaylistDetail(
  raw: RawTvBrowseResponse,
  playlistId: string
): { data: PlaylistPageData; nextContinuation?: string } | null {
  const cleanId = normalizePlaylistId(playlistId) ?? playlistId
  const twoColumn = raw.contents?.tvBrowseRenderer?.content?.tvSurfaceContentRenderer?.content?.twoColumnRenderer
  if (twoColumn) {
    const meta = twoColumn.leftColumn?.entityMetadataRenderer
    const title = readTvText(meta?.title) || 'Playlist'
    const bylineTexts = (meta?.bylines ?? [])
      .flatMap((line) => (line.lineRenderer?.items ?? []).map((item) => readTvText(item.lineItemRenderer?.text)))
      .filter((s) => s.length > 0)
    const subtitle = bylineTexts[0] || 'YouTube'

    const list = twoColumn.rightColumn?.playlistVideoListRenderer
    const seen = new Set<string>()
    const items: VideoCardItem[] = []
    for (const entry of list?.contents ?? []) {
      if (!entry.tileRenderer) continue
      const card = mapTvTileToCard(entry.tileRenderer)
      if (card && !seen.has(card.id)) {
        seen.add(card.id)
        items.push(card)
      }
    }

    return {
      data: {
        id: cleanId,
        title,
        subtitle,
        thumbnailUrl: items[0]?.thumbnailUrl ?? null,
        items
      },
      nextContinuation: list?.continuations?.[0]?.nextContinuationData?.continuation
    }
  }

  const sections = extractTvBrowseSections(raw, 'Playlist')
  const seen = new Set<string>()
  const items: VideoCardItem[] = []
  for (const sec of sections) {
    for (const item of sec.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        items.push(item)
      }
    }
  }
  if (items.length === 0) return null
  return {
    data: {
      id: cleanId,
      title: sections[0]?.title || 'Playlist',
      subtitle: 'YouTube',
      thumbnailUrl: items[0]?.thumbnailUrl ?? null,
      items
    }
  }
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

  const byId = new Map<string, PlaylistSummary>([
    [
      'WL',
      {
        id: 'WL',
        title: 'Watch Later',
        subtitle: 'Saved videos',
        thumbnailUrl: ''
      }
    ]
  ])

  const mergeList = (items: PlaylistSummary[]): void => {
    for (const item of items) {
      const existing = byId.get(item.id)
      if (!existing) {
        byId.set(item.id, item)
      } else {
        byId.set(item.id, {
          ...existing,
          title: item.title || existing.title,
          subtitle: item.subtitle !== 'Playlist' ? item.subtitle : existing.subtitle,
          thumbnailUrl: item.thumbnailUrl || existing.thumbnailUrl
        })
      }
    }
  }

  const browseTvPlaylists = async (browseId: string): Promise<void> => {
    try {
      const tvRes = await innertube.actions.execute('/browse', {
        browseId,
        client: 'TV'
      })
      mergeList(extractTvBrowsePlaylists(tvRes.data as RawTvBrowseResponse))
    } catch {
      // Try next library endpoint
    }
  }

  await browseTvPlaylists('FEplaylist_aggregation')
  if (byId.size <= 1 || !byId.has('LL')) {
    await browseTvPlaylists('FElibrary')
  }
  if (byId.size <= 1) {
    await browseTvPlaylists('FEmy_youtube')
  }

  try {
    const feed = await innertube.getPlaylists()
    const lists = (feed.playlists ?? []) as unknown as Array<Parameters<typeof mapPlaylistSummary>[0]>
    mergeList(lists.map(mapPlaylistSummary).filter((p): p is PlaylistSummary => p !== null))
  } catch {
    // WEB playlist endpoint rejects TV OAuth2 tokens
  }

  return Array.from(byId.values())
}

async function fetchTvPlaylistDetail(
  innertube: Innertube,
  playlistId: string
): Promise<PlaylistPageData | null> {
  const cleanId = normalizePlaylistId(playlistId) ?? playlistId
  const browseId = playlistId.startsWith('VL') ? playlistId : `VL${cleanId}`
  const res = await innertube.actions.execute('/browse', {
    browseId,
    client: 'TV'
  })
  const parsed = extractTvPlaylistDetail(res.data as RawTvBrowseResponse, cleanId)
  if (!parsed) return null

  const seen = new Set(parsed.data.items.map((i) => i.id))
  let continuation = parsed.nextContinuation
  for (let page = 0; page < 2 && continuation; page += 1) {
    try {
      const nextRes = await innertube.actions.execute('/browse', {
        continuation,
        client: 'TV'
      })
      const cont = (nextRes.data as RawTvBrowseResponse).continuationContents?.playlistVideoListContinuation
      for (const entry of cont?.contents ?? []) {
        if (!entry.tileRenderer) continue
        const card = mapTvTileToCard(entry.tileRenderer)
        if (card && !seen.has(card.id)) {
          seen.add(card.id)
          parsed.data.items.push(card)
        }
      }
      continuation = cont?.continuations?.[0]?.nextContinuationData?.continuation
    } catch {
      break
    }
  }

  if (!parsed.data.thumbnailUrl && parsed.data.items[0]?.thumbnailUrl) {
    parsed.data.thumbnailUrl = parsed.data.items[0].thumbnailUrl
  }
  return parsed.data
}

interface RawNextPlaylistResponse {
  contents?: {
    twoColumnWatchNextResults?: {
      playlist?: {
        playlist?: {
          title?: string
          ownerName?: { simpleText?: string; runs?: Array<{ text?: string }> }
          contents?: Array<{
            playlistPanelVideoRenderer?: {
              videoId?: string
              title?: { simpleText?: string; runs?: Array<{ text?: string }> }
              longBylineText?: { simpleText?: string; runs?: Array<{ text?: string }> }
              shortBylineText?: { simpleText?: string; runs?: Array<{ text?: string }> }
              thumbnail?: { thumbnails?: RawThumbnailLike[] }
            }
          }>
        }
      }
    }
  }
}

async function fetchNextMixPlaylistDetail(
  innertube: Innertube,
  playlistId: string
): Promise<PlaylistPageData | null> {
  const res = await innertube.actions.execute('/next', { playlistId })
  const pl = (res.data as RawNextPlaylistResponse).contents?.twoColumnWatchNextResults?.playlist?.playlist
  if (!pl?.contents?.length) return null

  const seen = new Set<string>()
  const items: VideoCardItem[] = []
  for (const entry of pl.contents) {
    const vr = entry.playlistPanelVideoRenderer
    const videoId = vr?.videoId
    const title = extractText(vr?.title)
    if (!videoId || !title || seen.has(videoId)) continue
    seen.add(videoId)
    const thumbnailUrl =
      pickBestThumbnailUrl(vr?.thumbnail?.thumbnails) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    const channelName = extractText(vr?.longBylineText ?? vr?.shortBylineText) || 'YouTube'
    items.push({
      id: videoId,
      title,
      channelName,
      channelId: null,
      publishedText: null,
      thumbnailUrl,
      heroThumbnailUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      description: null
    })
  }
  if (items.length === 0) return null
  return {
    id: playlistId,
    title: pl.title || 'Mix',
    subtitle: extractText(pl.ownerName) || 'YouTube Mix',
    thumbnailUrl: items[0]?.thumbnailUrl ?? null,
    items
  }
}

export async function fetchPlaylistDetail(
  innertube: Innertube,
  playlistId: string
): Promise<PlaylistPageData> {
  const cleanId = normalizePlaylistId(playlistId) ?? playlistId
  const loadWeb = async (): Promise<PlaylistPageData> => {
    const pl = await innertube.getPlaylist(cleanId)
    const items = mapUniqueFeedVideos(pl.items as unknown as RawFeedNode[])
    return {
      id: cleanId,
      title: pl.info.title ?? 'Playlist',
      subtitle: pl.info.author?.name ?? 'YouTube',
      thumbnailUrl: pickBestThumbnailUrl(pl.info.thumbnails) ?? items[0]?.thumbnailUrl ?? null,
      items
    }
  }

  const attempts: Array<() => Promise<PlaylistPageData | null>> = innertube.session.logged_in
    ? [() => fetchTvPlaylistDetail(innertube, cleanId), loadWeb]
    : [loadWeb, () => fetchTvPlaylistDetail(innertube, cleanId)]

  if (cleanId.startsWith('RD')) {
    attempts.push(() => fetchNextMixPlaylistDetail(innertube, cleanId))
  }

  let firstError: unknown
  for (const run of attempts) {
    try {
      const result = await run()
      if (result) return result
    } catch (err) {
      firstError ??= err
    }
  }

  throw firstError instanceof Error ? firstError : new Error('Unable to load playlist.')
}

interface ChannelFeedLike {
  videos?: unknown[]
  playlists?: unknown[]
  filters?: string[]
  has_continuation?: boolean
  getContinuation?: () => Promise<ChannelFeedLike>
  applyFilter?: (primaryFilter: string) => Promise<ChannelFeedLike>
}

interface ChannelTabCacheEntry {
  feed: ChannelFeedLike
  channelName: string
  channelId: string
  tab: ChannelTabKind
  sort: ChannelSortKind
  availableSorts: ChannelSortKind[]
}

const channelTabCache = new Map<string, ChannelTabCacheEntry>()

function storeChannelContinuation(entry: ChannelTabCacheEntry): string | null {
  if (!entry.feed.has_continuation || typeof entry.feed.getContinuation !== 'function') {
    return null
  }
  const token = randomUUID()
  channelTabCache.set(token, entry)
  if (channelTabCache.size > 24) {
    const oldest = channelTabCache.keys().next().value
    if (oldest) channelTabCache.delete(oldest)
  }
  return token
}

function parseAvailableSorts(filters: string[] | undefined): ChannelSortKind[] {
  const out: ChannelSortKind[] = []
  for (const raw of filters ?? []) {
    const lower = raw.trim().toLowerCase()
    if (lower === 'latest' && !out.includes('latest')) out.push('latest')
    else if (lower === 'popular' && !out.includes('popular')) out.push('popular')
    else if (lower === 'oldest' && !out.includes('oldest')) out.push('oldest')
  }
  return out
}

function toYoutubeSortLabel(sort: ChannelSortKind): string {
  if (sort === 'popular') return 'Popular'
  if (sort === 'oldest') return 'Oldest'
  return 'Latest'
}

export interface TvSubscribeState {
  subscribed: boolean
  subscribeParams?: string
  unsubscribeParams?: string
}

/**
 * Finds the first `subscribeButtonRenderer` inside a TV `/browse` channel payload.
 */
export function extractTvSubscribeState(raw: unknown): TvSubscribeState | null {
  const queue: unknown[] = [raw]
  const seen = new Set<unknown>()
  let steps = 0

  while (queue.length > 0 && steps < 4000) {
    const current = queue.shift()
    steps += 1
    if (!current || typeof current !== 'object' || seen.has(current)) continue
    seen.add(current)

    if (Array.isArray(current)) {
      for (const item of current) queue.push(item)
      continue
    }

    const record = current as Record<string, unknown>
    const subBtn = record.subscribeButtonRenderer as
      | {
          subscribed?: boolean
          subscribeEndpoint?: { params?: string }
          unsubscribeEndpoint?: { params?: string }
          onSubscribeEndpoints?: Array<{ subscribeEndpoint?: { params?: string } }>
          onUnsubscribeEndpoints?: Array<{
            unsubscribeEndpoint?: { params?: string }
            signalServiceEndpoint?: { actions?: Array<{ openPopupAction?: unknown }> }
          }>
        }
      | undefined
    if (subBtn && typeof subBtn.subscribed === 'boolean') {
      return {
        subscribed: subBtn.subscribed,
        subscribeParams:
          subBtn.subscribeEndpoint?.params ||
          subBtn.onSubscribeEndpoints?.[0]?.subscribeEndpoint?.params,
        unsubscribeParams:
          subBtn.unsubscribeEndpoint?.params ||
          subBtn.onUnsubscribeEndpoints?.[0]?.unsubscribeEndpoint?.params
      }
    }

    for (const value of Object.values(record)) {
      if (value && typeof value === 'object') queue.push(value)
    }
  }

  return null
}

function readChannelHeaderInfo(channel: {
  metadata?: unknown
  header?: unknown
}): {
  name: string
  handle: string | null
  subscriberText: string | null
  avatarUrl: string
  bannerUrl: string | null
  description: string | null
  isSubscribed: boolean
} {
  const meta = (channel.metadata ?? {}) as {
    title?: string
    vanity_channel_url?: string
    description?: string
    avatar?: RawThumbnailLike[]
  }
  const header = (channel.header ?? {}) as {
    page_title?: string
    banner?: RawThumbnailLike[]
    author?: { name?: string }
    subscribers?: { toString?: () => string; text?: string }
    subscribe_button?: { subscribed?: boolean }
    content?: {
      title?: { text?: { toString?: () => string; text?: string } }
      banner?: { image?: RawThumbnailLike[] }
      image?: { avatar?: { image?: RawThumbnailLike[] } }
      metadata?: {
        metadata_rows?: Array<{
          metadata_parts?: Array<{ text?: { toString?: () => string; text?: string } }>
        }>
      }
    }
  }

  const rows = header.content?.metadata?.metadata_rows ?? []
  const metaParts = rows
    .flatMap((row) => row.metadata_parts ?? [])
    .map((part) => extractText(part.text))
    .filter((s) => s.length > 0)

  const handleFromRows = metaParts.find((part) => part.startsWith('@')) ?? null
  const subscriberFromRows =
    metaParts.find((part) => /\bsubscriber|\bsubscribers\b|\bAbo/i.test(part)) ?? null

  const rawHandle = meta.vanity_channel_url?.trim() || null
  const handle =
    handleFromRows ||
    (rawHandle ? rawHandle.replace(/^https?:\/\/(?:www\.)?youtube\.com\/?/i, '') : null)

  return {
    name: meta.title || header.author?.name || extractText(header.content?.title?.text) || header.page_title || 'Channel',
    handle,
    subscriberText: subscriberFromRows || extractText(header.subscribers) || null,
    avatarUrl:
      pickBestThumbnailUrl(meta.avatar ?? header.content?.image?.avatar?.image) ?? '',
    bannerUrl: pickBestThumbnailUrl(header.banner ?? header.content?.banner?.image) ?? null,
    description: meta.description ?? null,
    isSubscribed: Boolean(header.subscribe_button?.subscribed)
  }
}

function buildChannelTabPage(options: {
  feed: ChannelFeedLike
  channelId: string
  channelName: string
  tab: ChannelTabKind
  sort: ChannelSortKind
  availableSorts: ChannelSortKind[]
}): ChannelTabPage {
  const { feed, channelId, channelName, tab, sort, availableSorts } = options
  const fallbackChannel = { name: channelName, id: channelId }

  if (tab === 'playlists') {
    const rawLists = (feed.playlists ?? feed.videos ?? []) as unknown as Array<
      Parameters<typeof mapPlaylistSummary>[0]
    >
    const seen = new Set<string>()
    const playlists: PlaylistSummary[] = []
    for (const node of rawLists) {
      const mapped = mapPlaylistSummary(node)
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id)
        playlists.push(mapped)
      }
    }
    const continuationToken = storeChannelContinuation({
      feed,
      channelId,
      channelName,
      tab,
      sort,
      availableSorts
    })
    return {
      tab,
      sort,
      items: [],
      playlists,
      hasMore: Boolean(continuationToken),
      continuationToken,
      availableSorts
    }
  }

  const rawNodes = (feed.videos ?? []) as RawFeedNode[]
  const items =
    tab === 'shorts'
      ? mapUniqueShortVideos(rawNodes, fallbackChannel)
      : mapUniqueFeedVideos(rawNodes, fallbackChannel)

  const continuationToken = storeChannelContinuation({
    feed,
    channelId,
    channelName,
    tab,
    sort,
    availableSorts
  })

  return {
    tab,
    sort,
    items,
    playlists: [],
    hasMore: Boolean(continuationToken),
    continuationToken,
    availableSorts
  }
}

export async function fetchChannelPage(
  publicClient: Innertube,
  channelId: string,
  signedInClient?: Innertube
): Promise<ChannelPageData> {
  const tvPromise =
    signedInClient?.session.logged_in
      ? signedInClient.actions
          .execute('/browse', { browseId: channelId, client: 'TV' })
          .then((res) => res.data)
          .catch(() => null)
      : Promise.resolve(null)

  const [channel, tvRaw] = await Promise.all([publicClient.getChannel(channelId), tvPromise])

  const headerInfo = readChannelHeaderInfo(channel)
  const tvSub = tvRaw ? extractTvSubscribeState(tvRaw) : null
  const isSubscribed = tvSub ? tvSub.subscribed : headerInfo.isSubscribed

  const availableTabs: ChannelTabKind[] = []
  if (channel.has_videos || (channel.videos?.length ?? 0) > 0) availableTabs.push('videos')
  if (channel.has_shorts) availableTabs.push('shorts')
  if (channel.has_live_streams) availableTabs.push('live')
  if (channel.has_playlists) availableTabs.push('playlists')
  if (availableTabs.length === 0) availableTabs.push('videos')

  let videosPage: ChannelTabPage | null = null
  if (channel.has_videos) {
    try {
      const videosTab = (await channel.getVideos()) as unknown as ChannelFeedLike
      const availableSorts = parseAvailableSorts(videosTab.filters)
      videosPage = buildChannelTabPage({
        feed: videosTab,
        channelId,
        channelName: headerInfo.name,
        tab: 'videos',
        sort: availableSorts[0] ?? 'latest',
        availableSorts
      })
    } catch {
      videosPage = null
    }
  }

  const fallbackVideos =
    videosPage && videosPage.items.length > 0
      ? videosPage.items
      : mapUniqueFeedVideos((channel.videos ?? []) as unknown as RawFeedNode[], {
          name: headerInfo.name,
          id: channelId
        })

  const finalVideos =
    fallbackVideos.length > 0 || !tvRaw
      ? fallbackVideos
      : extractTvBrowseSections(tvRaw as RawTvBrowseResponse, headerInfo.name).flatMap((s) => s.items)

  return {
    id: channelId,
    name: headerInfo.name,
    handle: headerInfo.handle,
    subscriberText: headerInfo.subscriberText,
    avatarUrl: headerInfo.avatarUrl,
    bannerUrl: headerInfo.bannerUrl,
    description: headerInfo.description,
    isSubscribed,
    availableTabs,
    videos: finalVideos,
    videosContinuationToken: videosPage?.continuationToken ?? null,
    videosHasMore: Boolean(videosPage?.hasMore),
    availableSorts: videosPage?.availableSorts ?? []
  }
}

export async function fetchChannelTab(
  publicClient: Innertube,
  req: {
    channelId: string
    tab: ChannelTabKind
    sort?: ChannelSortKind
    continuationToken?: string | null
  }
): Promise<ChannelTabPage> {
  if (req.continuationToken) {
    const cached = channelTabCache.get(req.continuationToken)
    if (!cached || typeof cached.feed.getContinuation !== 'function') {
      throw new Error('Channel page session expired. Reload the channel tab to fetch more videos.')
    }
    const nextFeed = await cached.feed.getContinuation()
    channelTabCache.delete(req.continuationToken)
    return buildChannelTabPage({
      feed: nextFeed,
      channelId: cached.channelId,
      channelName: cached.channelName,
      tab: cached.tab,
      sort: cached.sort,
      availableSorts: cached.availableSorts
    })
  }

  const channel = await publicClient.getChannel(req.channelId)
  const headerInfo = readChannelHeaderInfo(channel)
  const sort = req.sort ?? 'latest'

  let feed: ChannelFeedLike
  if (req.tab === 'shorts') {
    feed = (await channel.getShorts()) as unknown as ChannelFeedLike
  } else if (req.tab === 'live') {
    feed = (await channel.getLiveStreams()) as unknown as ChannelFeedLike
  } else if (req.tab === 'playlists') {
    feed = (await channel.getPlaylists()) as unknown as ChannelFeedLike
  } else {
    feed = (await channel.getVideos()) as unknown as ChannelFeedLike
  }

  const availableSorts = req.tab === 'videos' ? parseAvailableSorts(feed.filters) : []
  if (req.tab === 'videos' && sort !== 'latest' && typeof feed.applyFilter === 'function') {
    const wantedLabel = toYoutubeSortLabel(sort)
    if ((feed.filters ?? []).some((f) => f.toLowerCase() === wantedLabel.toLowerCase())) {
      feed = await feed.applyFilter(wantedLabel)
    }
  }

  return buildChannelTabPage({
    feed,
    channelId: req.channelId,
    channelName: headerInfo.name,
    tab: req.tab,
    sort,
    availableSorts
  })
}

export async function toggleChannelSubscribe(
  innertube: Innertube,
  channelId: string,
  subscribe: boolean
): Promise<boolean> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to subscribe to channels.')
  }

  let customParams: string | undefined
  try {
    const tvRes = await innertube.actions.execute('/browse', {
      browseId: channelId,
      client: 'TV'
    })
    const subState = extractTvSubscribeState(tvRes.data)
    customParams = subscribe ? subState?.subscribeParams : subState?.unsubscribeParams
  } catch {
    // Fall back to standard TV subscription params
  }

  const endpoint = subscribe ? '/subscription/subscribe' : '/subscription/unsubscribe'
  const params = customParams || (subscribe ? 'EgIIAhgA' : 'CgIIAhgA')
  try {
    await innertube.actions.execute(endpoint, {
      channelIds: [channelId],
      params,
      client: 'TV'
    })
    return subscribe
  } catch (tvErr) {
    if (subscribe) {
      await innertube.interact.subscribe(channelId).catch(() => {
        throw tvErr
      })
      return true
    }
    await innertube.interact.unsubscribe(channelId).catch(() => {
      throw tvErr
    })
    return false
  }
}

export async function createUserPlaylist(
  innertube: Innertube,
  req: {
    title: string
    videoIds?: string[]
    privacy?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
  }
): Promise<PlaylistSummary> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to create playlists.')
  }
  const title = req.title.trim()
  if (!title) {
    throw new Error('Enter a playlist name.')
  }
  const privacyStatus = req.privacy ?? 'PRIVATE'
  const videoIds = (req.videoIds ?? []).filter((id) => id.trim().length > 0)

  let playlistId: string | undefined
  let lastError: unknown
  try {
    const tvRes = await innertube.actions.execute('/playlist/create', {
      title,
      ...(videoIds.length > 0 ? { videoIds } : {}),
      privacyStatus,
      client: 'TV'
    })
    playlistId = (tvRes.data as { playlistId?: string })?.playlistId
  } catch (err) {
    lastError = err
  }

  if (!playlistId) {
    try {
      const webRes = await innertube.playlist.create(title, videoIds, privacyStatus)
      playlistId = webRes.playlist_id
    } catch (err) {
      lastError ??= err
    }
  }

  if (!playlistId) {
    throw lastError instanceof Error
      ? lastError
      : new Error('YouTube did not return a playlist ID.')
  }

  const privacyLabel =
    privacyStatus === 'PUBLIC' ? 'Public' : privacyStatus === 'UNLISTED' ? 'Unlisted' : 'Private'
  const firstVideoId = videoIds[0]
  return {
    id: normalizePlaylistId(playlistId) ?? playlistId,
    title,
    subtitle: firstVideoId ? `${privacyLabel} · 1 video` : privacyLabel,
    thumbnailUrl: firstVideoId ? `https://i.ytimg.com/vi/${firstVideoId}/hqdefault.jpg` : ''
  }
}

export async function addVideoToUserPlaylist(
  innertube: Innertube,
  playlistId: string,
  videoId: string
): Promise<void> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to save videos to playlists.')
  }
  const cleanId = normalizePlaylistId(playlistId) ?? playlistId
  let firstError: unknown
  try {
    const tvRes = await innertube.actions.execute('/browse/edit_playlist', {
      playlistId: cleanId,
      actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId }],
      client: 'TV'
    })
    const status = (tvRes.data as { status?: string })?.status
    if (status === 'STATUS_FAILED') {
      throw new Error('YouTube rejected adding this video to the playlist.')
    }
    return
  } catch (err) {
    firstError = err
  }

  try {
    const webRes = await innertube.playlist.addVideos(cleanId, [videoId])
    const actionResult = webRes.action_result as Array<{ status?: string }> | undefined
    if (actionResult?.some((a) => a.status === 'STATUS_FAILED')) {
      throw new Error('YouTube rejected adding this video to the playlist.')
    }
  } catch (webErr) {
    throw firstError instanceof Error
      ? firstError
      : new Error('Failed to save video to playlist.', { cause: webErr })
  }
}

export async function removeVideoFromUserPlaylist(
  innertube: Innertube,
  playlistId: string,
  videoId: string
): Promise<void> {
  if (!innertube.session.logged_in) {
    throw new Error('Sign in with Google to edit playlists.')
  }
  const cleanId = normalizePlaylistId(playlistId) ?? playlistId
  try {
    await innertube.actions.execute('/browse/edit_playlist', {
      playlistId: cleanId,
      actions: [{ action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: videoId }],
      client: 'TV'
    })
  } catch {
    await innertube.playlist.removeVideos(cleanId, [videoId])
  }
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

export function mapUniqueFeedVideos(
  nodes: RawFeedNode[],
  fallbackChannel?: { name?: string; id?: string | null }
): VideoCardItem[] {
  const seen = new Set<string>()
  const cards: VideoCardItem[] = []
  for (const node of nodes) {
    const card = mapFeedNodeToCard(node, fallbackChannel)
    if (card && !seen.has(card.id)) {
      seen.add(card.id)
      cards.push(card)
    }
  }
  return cards
}

export function mapUniqueShortVideos(
  nodes: RawFeedNode[],
  fallbackChannel?: { name?: string; id?: string | null }
): VideoCardItem[] {
  const seen = new Set<string>()
  const cards: VideoCardItem[] = []
  for (const node of nodes) {
    const card = mapShortNodeToCard(node, fallbackChannel)
    if (card && !seen.has(card.id)) {
      seen.add(card.id)
      cards.push(card)
    }
  }
  return cards
}
