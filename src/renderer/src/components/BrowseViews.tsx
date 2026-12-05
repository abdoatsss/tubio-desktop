import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Download, ListPlus, ListVideo, Play, RefreshCw, Search, UserPlus } from 'lucide-react'
import { formatSubtitleLine } from '@shared/feedMapper'
import type {
  AppSettings,
  ChannelPageData,
  HomeFeedResult,
  HomeFeedSection,
  PlaylistPageData,
  PlaylistSummary,
  Profile,
  SearchResultsData,
  VideoCardItem,
  WatchProgressItem
} from '@shared/types'
import { AppleTvHero } from './AppleTvHero'
import { MediaRow } from './MediaRow'
import './BrowseViews.css'

export function HomeView({
  profile,
  feed,
  continueItems,
  loading,
  error,
  settings,
  queuedIds,
  onRefresh,
  onPlay,
  onAddToQueue,
  onDownload,
  onPrefetch,
  onSignIn,
  onOpenChannel
}: {
  profile: Profile
  feed: HomeFeedResult | null
  continueItems: WatchProgressItem[]
  loading: boolean
  error: string | null
  settings: AppSettings
  queuedIds?: ReadonlySet<string>
  onRefresh: () => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onDownload: (item: VideoCardItem) => void
  onPrefetch: (item: VideoCardItem) => void
  onSignIn: () => void
  onOpenChannel: (channelId: string) => void
}): React.JSX.Element {
  const [heroIdx, setHeroIdx] = useState(0)

  const allItems = feed?.sections.flatMap((s) => s.items) ?? []
  const heroItems = allItems.slice(0, 8)
  const continueCards: VideoCardItem[] = continueItems
    .filter((w) => w.positionSeconds > 3 && (w.durationSeconds <= 0 || w.positionSeconds / w.durationSeconds < 0.95))
    .map((w) => ({
      id: w.videoId,
      title: w.title,
      channelName: w.channelName,
      publishedText: null,
      thumbnailUrl: w.thumbnailUrl,
      heroThumbnailUrl: w.thumbnailUrl,
      progressFraction: w.durationSeconds > 0 ? w.positionSeconds / w.durationSeconds : 0
    }))

  const handleFocusCard = (item: VideoCardItem): void => {
    const idx = heroItems.findIndex((h) => h.id === item.id)
    if (idx >= 0) setHeroIdx(idx)
  }

  return (
    <div
      className={`browse-page calm-scroll view-fade ${
        heroItems.length === 0 ? 'browse-page--no-hero' : ''
      }`}
    >
      {heroItems.length > 0 && (
        <AppleTvHero
          items={heroItems}
          activeIndex={heroIdx}
          onChangeIndex={setHeroIdx}
          onPlay={onPlay}
          onDownload={onDownload}
          onOpenChannel={onOpenChannel}
        />
      )}

      {profile.kind === 'guest' && (
        <div className="browse-guest-strip glass-surface">
          <span>Guest mode — sign in with Google for your personalized Home, Subscriptions, and History.</span>
          <button type="button" className="hero-play-pill" onClick={onSignIn}>
            <UserPlus size={15} />
            <span>Sign in with Google</span>
          </button>
        </div>
      )}

      {error && (
        <div className="browse-error glass-surface">
          <span>{error}</span>
          <button type="button" className="hero-play-pill" onClick={onRefresh}>
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !feed && (
        <div className="browse-loading">
          <div className="browse-hero-skeleton" />
          <div className="browse-row-skeleton">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="browse-card-skeleton" />
            ))}
          </div>
        </div>
      )}

      <div className="browse-rows">
        {continueCards.length > 0 && (
          <MediaRow
            title="Continue Watching"
            items={continueCards}
            cardSize={settings.cardSize}
            queuedIds={queuedIds}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            onDownload={onDownload}
            onPrefetch={onPrefetch}
          />
        )}

        {feed?.sections.map((section) => (
          <MediaRow
            key={section.id}
            title={section.title}
            items={section.items}
            cardSize={settings.cardSize}
            queuedIds={queuedIds}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            onDownload={onDownload}
            onFocusItem={handleFocusCard}
            onPrefetch={onPrefetch}
          />
        ))}
      </div>
    </div>
  )
}

export function SearchView({
  profileId,
  query,
  searchTrigger = 0,
  focusTrigger = 0,
  queuedIds,
  onQueryChange,
  onPlay,
  onAddToQueue,
  onDownload,
  onPrefetch,
  onOpenChannel,
  onOpenPlaylist
}: {
  profileId: string
  query: string
  searchTrigger?: number
  focusTrigger?: number
  queuedIds?: ReadonlySet<string>
  onQueryChange: (q: string) => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onDownload: (item: VideoCardItem) => void
  onPrefetch: (item: VideoCardItem) => void
  onOpenChannel: (channelId: string) => void
  onOpenPlaylist: (playlistId: string) => void
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [results, setResults] = useState<SearchResultsData | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (focusTrigger <= 0) return
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [focusTrigger])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) return
    const timer = setTimeout(() => {
      void window.tubio
        .getSearchSuggestions(profileId, trimmed)
        .then(setSuggestions)
        .catch(() => setSuggestions([]))
    }, 220)
    return () => clearTimeout(timer)
  }, [profileId, query])

  const runSearch = async (term: string): Promise<void> => {
    if (!term.trim()) return
    onQueryChange(term)
    setLoading(true)
    try {
      const res = await window.tubio.searchYouTube(profileId, term.trim())
      setResults(res)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const trimmed = query.trim()
    if (searchTrigger <= 0 || !trimmed) return
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      void window.tubio
        .searchYouTube(profileId, trimmed)
        .then((res) => {
          if (!cancelled) setResults(res)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [profileId, query, searchTrigger])

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="browse-header">
        <h1 className="browse-heading">Search</h1>
        <form
          className="search-bar glass-surface"
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch(query)
          }}
        >
          <Search size={17} />
          <input
            ref={inputRef}
            type="search"
            autoFocus
            placeholder="Search videos, channels, and playlists…"
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value)
              if (!e.target.value.trim()) setSuggestions([])
            }}
          />
        </form>

        {suggestions.length > 0 && (
          <div className="search-suggestions">
            {suggestions.slice(0, 7).map((sug) => (
              <button
                key={sug}
                type="button"
                className="search-chip"
                onClick={() => void runSearch(sug)}
              >
                {sug}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && <div className="browse-status">Searching YouTube…</div>}

      {results && (
        <div className="browse-rows">
          {results.channels.length > 0 && (
            <section className="search-channels-section">
              <h2 className="media-row-title">Channels</h2>
              <div className="search-channels-row">
                {results.channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className="search-channel-card glass-surface"
                    onClick={() => onOpenChannel(ch.id)}
                  >
                    {ch.avatarUrl && <img src={ch.avatarUrl} alt={ch.name} />}
                    <span className="search-channel-name">{ch.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.videos.length > 0 && (
            <MediaRow
              title="Videos"
              items={results.videos}
              queuedIds={queuedIds}
              onPlay={onPlay}
              onAddToQueue={onAddToQueue}
              onDownload={onDownload}
              onPrefetch={onPrefetch}
            />
          )}

          {results.playlists.length > 0 && (
            <section className="search-channels-section">
              <h2 className="media-row-title">Playlists</h2>
              <div className="playlist-grid">
                {results.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className="playlist-card"
                    onClick={() => onOpenPlaylist(pl.id)}
                  >
                    <div className="playlist-thumb-wrap">
                      {pl.thumbnailUrl ? (
                        <img src={pl.thumbnailUrl} alt="" />
                      ) : (
                        <ListVideo size={28} />
                      )}
                    </div>
                    <span className="playlist-title">{pl.title}</span>
                    <span className="playlist-sub">{pl.subtitle}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

export function SectionsFeedView({
  title,
  emptyMessage,
  loadSections,
  queuedIds,
  onPlay,
  onAddToQueue,
  onDownload,
  onPrefetch
}: {
  title: string
  emptyMessage: string
  loadSections: () => Promise<HomeFeedSection[]>
  queuedIds?: ReadonlySet<string>
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onDownload: (item: VideoCardItem) => void
  onPrefetch: (item: VideoCardItem) => void
}): React.JSX.Element {
  const [sections, setSections] = useState<HomeFeedSection[]>([])
  const [loading, setLoading] = useState(true)
  const [heroIdx, setHeroIdx] = useState(0)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await loadSections()
        if (!cancelled) setSections(res)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadSections])

  const allItems = sections.flatMap((s) => s.items)

  return (
    <div className="browse-page calm-scroll view-fade">
      {allItems.length > 0 && (
        <AppleTvHero
          items={allItems.slice(0, 6)}
          activeIndex={heroIdx}
          onChangeIndex={setHeroIdx}
          onPlay={onPlay}
          onDownload={onDownload}
        />
      )}

      <div className="browse-header">
        <h1 className="browse-heading">{title}</h1>
      </div>

      {loading && sections.length === 0 && <div className="browse-status">Loading…</div>}
      {!loading && sections.length === 0 && <div className="browse-status">{emptyMessage}</div>}

      <div className="browse-rows">
        {sections.map((section) => (
          <MediaRow
            key={section.id}
            title={section.title}
            items={section.items}
            queuedIds={queuedIds}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            onDownload={onDownload}
            onPrefetch={onPrefetch}
          />
        ))}
      </div>
    </div>
  )
}

export function GridVideosView({
  title,
  emptyMessage,
  loadVideos,
  queuedIds,
  onPlay,
  onAddToQueue,
  onDownload
}: {
  title: string
  emptyMessage: string
  loadVideos: () => Promise<VideoCardItem[]>
  queuedIds?: ReadonlySet<string>
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onDownload: (item: VideoCardItem) => void
}): React.JSX.Element {
  const [videos, setVideos] = useState<VideoCardItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await loadVideos()
        if (!cancelled) setVideos(res)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadVideos])

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="browse-header">
        <h1 className="browse-heading">{title}</h1>
      </div>

      {loading && <div className="browse-status">Loading…</div>}
      {!loading && videos.length === 0 && <div className="browse-status">{emptyMessage}</div>}

      <div className="browse-video-grid">
        {videos.map((item) => (
          <div key={item.id} className="media-card-slot">
            <button type="button" className="media-card" onClick={() => onPlay(item)}>
              <div className="media-card-thumb-wrap">
                <img src={item.thumbnailUrl} alt="" loading="lazy" className="media-card-thumb" />
                {typeof item.progressFraction === 'number' && item.progressFraction > 0.02 && (
                  <div className="media-card-progress-track">
                    <div
                      className="media-card-progress-fill"
                      style={{ width: `${Math.min(100, Math.round(item.progressFraction * 100))}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="media-card-meta">
                <span className="media-card-title">{item.title}</span>
                <span className="media-card-subtitle">
                  {formatSubtitleLine(item.channelName, item.publishedText)}
                </span>
              </div>
            </button>
            <div className="media-card-actions">
              {onAddToQueue && (
                <button
                  type="button"
                  className={`media-card-action-btn glass-surface ${
                    queuedIds?.has(item.id) ? 'media-card-action-btn--queued' : ''
                  }`}
                  aria-label={
                    queuedIds?.has(item.id)
                      ? `${item.title} is in queue`
                      : `Add ${item.title} to queue`
                  }
                  title={queuedIds?.has(item.id) ? 'In queue' : 'Add to queue'}
                  onClick={(e) => {
                    e.stopPropagation()
                    onAddToQueue(item)
                  }}
                >
                  {queuedIds?.has(item.id) ? (
                    <Check size={14} strokeWidth={2.3} />
                  ) : (
                    <ListPlus size={14} strokeWidth={2.1} />
                  )}
                </button>
              )}

              <button
                type="button"
                className="media-card-action-btn glass-surface"
                aria-label={`Download ${item.title}`}
                title="Download"
                onClick={(e) => {
                  e.stopPropagation()
                  onDownload(item)
                }}
              >
                <Download size={14} strokeWidth={2.1} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PlaylistsView({
  profileId,
  onOpenPlaylist
}: {
  profileId: string
  onOpenPlaylist: (playlistId: string) => void
}): React.JSX.Element {
  const [state, setState] = useState<{
    key: string
    playlists: PlaylistSummary[]
    error: string | null
  }>({ key: '', playlists: [], error: null })

  useEffect(() => {
    let cancelled = false
    void window.tubio
      .getPlaylists(profileId)
      .then((res) => {
        if (!cancelled) setState({ key: profileId, playlists: res, error: null })
      })
      .catch((err) => {
        if (!cancelled) {
          setState({
            key: profileId,
            playlists: [],
            error: err instanceof Error ? err.message : 'Unable to load playlists.'
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [profileId])

  const loading = state.key !== profileId
  const playlists = loading ? [] : state.playlists
  const error = loading ? null : state.error

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="browse-header">
        <h1 className="browse-heading">Playlists</h1>
      </div>
      {loading && <div className="browse-status">Loading playlists…</div>}
      {!loading && error && <div className="browse-status">{error}</div>}
      {!loading && !error && playlists.length === 0 && (
        <div className="browse-status">Sign in with Google to access your YouTube playlists.</div>
      )}
      <div className="playlist-grid playlist-grid--padded">
        {playlists.map((pl) => (
          <button
            key={pl.id}
            type="button"
            className="playlist-card"
            onClick={() => onOpenPlaylist(pl.id)}
          >
            <div className="playlist-thumb-wrap">
              {pl.thumbnailUrl ? <img src={pl.thumbnailUrl} alt="" /> : <ListVideo size={28} />}
            </div>
            <span className="playlist-title">{pl.title}</span>
            <span className="playlist-sub">{pl.subtitle}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function PlaylistDetailView({
  profileId,
  playlistId,
  queuedIds,
  onBack,
  onPlay,
  onAddToQueue
}: {
  profileId: string
  playlistId: string
  queuedIds?: ReadonlySet<string>
  onBack: () => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
}): React.JSX.Element {
  const requestKey = `${profileId}:${playlistId}`
  const [state, setState] = useState<{
    key: string
    data: PlaylistPageData | null
    error: string | null
  }>({ key: '', data: null, error: null })

  useEffect(() => {
    let cancelled = false
    void window.tubio
      .getPlaylistDetail(profileId, playlistId)
      .then((res) => {
        if (!cancelled) setState({ key: requestKey, data: res, error: null })
      })
      .catch((err) => {
        if (!cancelled) {
          setState({
            key: requestKey,
            data: null,
            error: err instanceof Error ? err.message : 'Unable to load playlist.'
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [playlistId, profileId, requestKey])

  const loading = state.key !== requestKey
  const data = loading ? null : state.data
  const error = loading ? null : state.error

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="browse-header">
        <button type="button" className="music-back-pill glass-surface" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>
        {data && (
          <div className="detail-head-row">
            <div>
              <h1 className="browse-heading">{data.title}</h1>
              <p className="detail-sub">{data.subtitle}</p>
            </div>
            {data.items[0] && (
              <button
                type="button"
                className="hero-play-pill"
                onClick={() => {
                  const first = data.items[0]
                  if (first) onPlay(first)
                }}
              >
                <Play size={15} fill="currentColor" strokeWidth={0} />
                <span>Play All</span>
              </button>
            )}
          </div>
        )}
      </div>

      {loading && <div className="browse-status">Loading playlist…</div>}
      {!loading && error && <div className="browse-status">{error}</div>}
      {!loading && !error && data && data.items.length === 0 && (
        <div className="browse-status">This playlist has no videos yet.</div>
      )}

      {data && data.items.length > 0 && (
        <div className="browse-video-grid">
          {data.items.map((item) => (
            <div key={item.id} className="media-card-slot">
              <button type="button" className="media-card" onClick={() => onPlay(item)}>
                <div className="media-card-thumb-wrap">
                  <img src={item.thumbnailUrl} alt="" className="media-card-thumb" />
                </div>
                <div className="media-card-meta">
                  <span className="media-card-title">{item.title}</span>
                  <span className="media-card-subtitle">{item.channelName}</span>
                </div>
              </button>
              {onAddToQueue && (
                <div className="media-card-actions">
                  <button
                    type="button"
                    className={`media-card-action-btn glass-surface ${
                      queuedIds?.has(item.id) ? 'media-card-action-btn--queued' : ''
                    }`}
                    aria-label={
                      queuedIds?.has(item.id)
                        ? `${item.title} is in queue`
                        : `Add ${item.title} to queue`
                    }
                    title={queuedIds?.has(item.id) ? 'In queue' : 'Add to queue'}
                    onClick={(e) => {
                      e.stopPropagation()
                      onAddToQueue(item)
                    }}
                  >
                    {queuedIds?.has(item.id) ? (
                      <Check size={14} strokeWidth={2.3} />
                    ) : (
                      <ListPlus size={14} strokeWidth={2.1} />
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChannelView({
  profileId,
  channelId,
  queuedIds,
  onBack,
  onPlay,
  onAddToQueue,
  onDownload
}: {
  profileId: string
  channelId: string
  queuedIds?: ReadonlySet<string>
  onBack: () => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onDownload: (item: VideoCardItem) => void
}): React.JSX.Element {
  const [data, setData] = useState<ChannelPageData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void window.tubio
      .getChannelPage(profileId, channelId)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [channelId, profileId])

  const handleToggleSub = async (): Promise<void> => {
    if (!data) return
    const next = await window.tubio
      .toggleSubscribe(profileId, channelId, !data.isSubscribed)
      .catch(() => data.isSubscribed)
    setData({ ...data, isSubscribed: next })
  }

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="channel-hero">
        {data?.bannerUrl && <img src={data.bannerUrl} alt="" className="channel-banner" />}
        <div className="channel-scrim" />
        <div className="channel-head-inner">
          <button type="button" className="music-back-pill glass-surface" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>

          {data && (
            <div className="channel-identity-row">
              {data.avatarUrl && <img src={data.avatarUrl} alt={data.name} className="channel-avatar" />}
              <div className="channel-meta">
                <h1 className="browse-heading">{data.name}</h1>
                {data.description && <p className="channel-desc">{data.description}</p>}
              </div>
              <button type="button" className="hero-play-pill" onClick={() => void handleToggleSub()}>
                <span>{data.isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {loading && <div className="browse-status">Loading channel…</div>}

      {data && (
        <div className="browse-rows">
          <MediaRow
            title="Videos"
            items={data.videos}
            queuedIds={queuedIds}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            onDownload={onDownload}
          />
        </div>
      )}
    </div>
  )
}
