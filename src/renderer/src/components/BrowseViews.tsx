import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Download,
  ListPlus,
  ListVideo,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus
} from 'lucide-react'
import { formatSubtitleLine } from '@shared/feedMapper'
import type {
  AppSettings,
  ChannelPageData,
  ChannelSortKind,
  ChannelTabKind,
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
  onSaveToPlaylist,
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
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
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
          onSaveToPlaylist={onSaveToPlaylist}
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
            onSaveToPlaylist={onSaveToPlaylist}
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
            onSaveToPlaylist={onSaveToPlaylist}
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
  onSaveToPlaylist,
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
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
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
              onSaveToPlaylist={onSaveToPlaylist}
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
  onSaveToPlaylist,
  onDownload,
  onPrefetch
}: {
  title: string
  emptyMessage: string
  loadSections: () => Promise<HomeFeedSection[]>
  queuedIds?: ReadonlySet<string>
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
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
          onSaveToPlaylist={onSaveToPlaylist}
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
            onSaveToPlaylist={onSaveToPlaylist}
            onDownload={onDownload}
            onPrefetch={onPrefetch}
          />
        ))}
      </div>
    </div>
  )
}

function VideoGridCard({
  item,
  queued,
  onPlay,
  onAddToQueue,
  onSaveToPlaylist,
  onDownload,
  onRemoveFromPlaylist
}: {
  item: VideoCardItem
  queued?: boolean
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
  onRemoveFromPlaylist?: (item: VideoCardItem) => void
}): React.JSX.Element {
  return (
    <div className="media-card-slot">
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
              queued ? 'media-card-action-btn--queued' : ''
            }`}
            aria-label={queued ? `${item.title} is in queue` : `Add ${item.title} to queue`}
            title={queued ? 'In queue' : 'Add to queue'}
            onClick={(e) => {
              e.stopPropagation()
              onAddToQueue(item)
            }}
          >
            {queued ? <Check size={14} strokeWidth={2.3} /> : <ListPlus size={14} strokeWidth={2.1} />}
          </button>
        )}

        {onSaveToPlaylist && !item.localMediaUrl && (
          <button
            type="button"
            className="media-card-action-btn glass-surface"
            aria-label={`Save ${item.title} to playlist`}
            title="Save to playlist"
            onClick={(e) => {
              e.stopPropagation()
              onSaveToPlaylist(item)
            }}
          >
            <BookmarkPlus size={14} strokeWidth={2.1} />
          </button>
        )}

        {onDownload && !item.localMediaUrl && (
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
        )}

        {onRemoveFromPlaylist && (
          <button
            type="button"
            className="media-card-action-btn glass-surface"
            aria-label={`Remove ${item.title} from playlist`}
            title="Remove from playlist"
            onClick={(e) => {
              e.stopPropagation()
              onRemoveFromPlaylist(item)
            }}
          >
            <Trash2 size={14} strokeWidth={2.1} />
          </button>
        )}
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
  onSaveToPlaylist,
  onDownload
}: {
  title: string
  emptyMessage: string
  loadVideos: () => Promise<VideoCardItem[]>
  queuedIds?: ReadonlySet<string>
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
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
          <VideoGridCard
            key={item.id}
            item={item}
            queued={queuedIds?.has(item.id)}
            onPlay={onPlay}
            onAddToQueue={onAddToQueue}
            onSaveToPlaylist={onSaveToPlaylist}
            onDownload={onDownload}
          />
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
  const [createOpen, setCreateOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [privacy, setPrivacy] = useState<'PRIVATE' | 'UNLISTED' | 'PUBLIC'>('PRIVATE')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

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

  const handleCreatePlaylist = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = newTitle.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setCreateError(null)
    try {
      const created = await window.tubio.createPlaylist(profileId, {
        title: trimmed,
        privacy
      })
      setState((prev) => ({
        key: profileId,
        playlists: [created, ...prev.playlists],
        error: null
      }))
      setNewTitle('')
      setCreateOpen(false)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create playlist.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="browse-page calm-scroll view-fade">
      <div className="browse-header">
        <div className="browse-header-row">
          <h1 className="browse-heading">Playlists</h1>
          <button
            type="button"
            className="hero-play-pill"
            onClick={() => {
              setCreateOpen((v) => !v)
              setCreateError(null)
            }}
          >
            <Plus size={15} strokeWidth={2.2} />
            <span>New playlist</span>
          </button>
        </div>

        {createOpen && (
          <form
            className="playlist-create-card glass-surface"
            onSubmit={(e) => void handleCreatePlaylist(e)}
          >
            <input
              type="text"
              className="playlist-create-input"
              placeholder="Playlist name…"
              maxLength={120}
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <div className="playlist-create-actions">
              <div className="playlist-privacy-pills" role="group" aria-label="Playlist visibility">
                {(['PRIVATE', 'UNLISTED', 'PUBLIC'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`playlist-chip ${privacy === opt ? 'playlist-chip--active' : ''}`}
                    onClick={() => setPrivacy(opt)}
                  >
                    {opt === 'PRIVATE' ? 'Private' : opt === 'UNLISTED' ? 'Unlisted' : 'Public'}
                  </button>
                ))}
              </div>
              <div className="playlist-create-submit">
                <button
                  type="button"
                  className="playlist-chip"
                  onClick={() => {
                    setCreateOpen(false)
                    setCreateError(null)
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="hero-play-pill"
                  disabled={!newTitle.trim() || creating}
                >
                  <span>{creating ? 'Creating…' : 'Create'}</span>
                </button>
              </div>
            </div>
            {createError && <p className="playlist-create-error">{createError}</p>}
          </form>
        )}
      </div>

      {loading && <div className="browse-status">Loading playlists…</div>}
      {!loading && error && <div className="browse-status">{error}</div>}
      {!loading && !error && playlists.length === 0 && (
        <div className="browse-status">Sign in with Google to access or create your YouTube playlists.</div>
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
  onAddToQueue,
  onSaveToPlaylist,
  onDownload
}: {
  profileId: string
  playlistId: string
  queuedIds?: ReadonlySet<string>
  onBack: () => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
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
  const cleanId = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId
  const canEditPlaylist = !cleanId.startsWith('RD') && cleanId !== 'LL'

  const handleRemoveFromPlaylist = async (item: VideoCardItem): Promise<void> => {
    if (!data) return
    try {
      await window.tubio.removeVideoFromPlaylist(profileId, playlistId, item.id)
      setState((prev) =>
        prev.data
          ? {
              ...prev,
              data: {
                ...prev.data,
                items: prev.data.items.filter((v) => v.id !== item.id)
              }
            }
          : prev
      )
    } catch {
      // Non-editable playlist
    }
  }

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
            <VideoGridCard
              key={item.id}
              item={item}
              queued={queuedIds?.has(item.id)}
              onPlay={onPlay}
              onAddToQueue={onAddToQueue}
              onSaveToPlaylist={onSaveToPlaylist}
              onDownload={onDownload}
              onRemoveFromPlaylist={canEditPlaylist ? (v) => void handleRemoveFromPlaylist(v) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface ChannelTabViewState {
  tab: ChannelTabKind
  sort: ChannelSortKind
  items: VideoCardItem[]
  playlists: PlaylistSummary[]
  hasMore: boolean
  continuationToken: string | null
  availableSorts: ChannelSortKind[]
}

const CHANNEL_TAB_LABELS: Record<ChannelTabKind, string> = {
  videos: 'Videos',
  shorts: 'Shorts',
  live: 'Live',
  playlists: 'Playlists'
}

const CHANNEL_SORT_LABELS: Record<ChannelSortKind, string> = {
  latest: 'Latest',
  popular: 'Popular',
  oldest: 'Oldest'
}

export function ChannelView({
  profileId,
  channelId,
  queuedIds,
  onBack,
  onPlay,
  onAddToQueue,
  onSaveToPlaylist,
  onDownload,
  onOpenPlaylist
}: {
  profileId: string
  channelId: string
  queuedIds?: ReadonlySet<string>
  onBack: () => void
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
  onOpenPlaylist?: (playlistId: string) => void
}): React.JSX.Element {
  const requestKey = `${profileId}:${channelId}`
  const [channelState, setChannelState] = useState<{
    key: string
    data: ChannelPageData | null
    error: string | null
    tabState: ChannelTabViewState | null
  }>({ key: '', data: null, error: null, tabState: null })
  const [subBusy, setSubBusy] = useState(false)
  const [subError, setSubError] = useState<string | null>(null)
  const [tabLoading, setTabLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [tabError, setTabError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.tubio
      .getChannelPage(profileId, channelId)
      .then((res) => {
        if (cancelled) return
        setChannelState({
          key: requestKey,
          data: res,
          error: null,
          tabState: {
            tab: 'videos',
            sort: 'latest',
            items: res.videos,
            playlists: [],
            hasMore: res.videosHasMore,
            continuationToken: res.videosContinuationToken,
            availableSorts: res.availableSorts
          }
        })
        setSubError(null)
        setTabError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setChannelState({
            key: requestKey,
            data: null,
            error: err instanceof Error ? err.message : 'Unable to load channel.',
            tabState: null
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [channelId, profileId, requestKey])

  const loading = channelState.key !== requestKey
  const data = loading ? null : channelState.data
  const error = loading ? null : channelState.error
  const tabState = loading ? null : channelState.tabState

  const handleToggleSub = async (): Promise<void> => {
    if (!data || subBusy) return
    setSubBusy(true)
    setSubError(null)
    try {
      const next = await window.tubio.toggleSubscribe(profileId, channelId, !data.isSubscribed)
      setChannelState((prev) =>
        prev.data ? { ...prev, data: { ...prev.data, isSubscribed: next } } : prev
      )
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Failed to update subscription.')
    } finally {
      setSubBusy(false)
    }
  }

  const switchTabOrSort = async (nextTab: ChannelTabKind, nextSort: ChannelSortKind): Promise<void> => {
    setTabLoading(true)
    setTabError(null)
    try {
      const page = await window.tubio.getChannelTab(profileId, {
        channelId,
        tab: nextTab,
        sort: nextSort
      })
      setChannelState((prev) => ({
        ...prev,
        tabState: {
          tab: page.tab,
          sort: page.sort,
          items: page.items,
          playlists: page.playlists,
          hasMore: page.hasMore,
          continuationToken: page.continuationToken,
          availableSorts: page.availableSorts
        }
      }))
    } catch (err) {
      setTabError(err instanceof Error ? err.message : 'Unable to load channel tab.')
    } finally {
      setTabLoading(false)
    }
  }

  const handleLoadMore = async (): Promise<void> => {
    if (!tabState?.continuationToken || loadingMore) return
    setLoadingMore(true)
    setTabError(null)
    try {
      const page = await window.tubio.getChannelTab(profileId, {
        channelId,
        tab: tabState.tab,
        sort: tabState.sort,
        continuationToken: tabState.continuationToken
      })
      setChannelState((prev) => {
        if (!prev.tabState) return prev
        const existingItemIds = new Set(prev.tabState.items.map((v) => v.id))
        const existingPlIds = new Set(prev.tabState.playlists.map((p) => p.id))
        return {
          ...prev,
          tabState: {
            ...prev.tabState,
            items: [
              ...prev.tabState.items,
              ...page.items.filter((v) => !existingItemIds.has(v.id))
            ],
            playlists: [
              ...prev.tabState.playlists,
              ...page.playlists.filter((p) => !existingPlIds.has(p.id))
            ],
            hasMore: page.hasMore,
            continuationToken: page.continuationToken
          }
        }
      })
    } catch (err) {
      setTabError(err instanceof Error ? err.message : 'Unable to load more videos.')
    } finally {
      setLoadingMore(false)
    }
  }

  const subtitleParts = [data?.handle, data?.subscriberText].filter((s): s is string => Boolean(s))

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
                {subtitleParts.length > 0 && (
                  <p className="detail-sub">{subtitleParts.join(' · ')}</p>
                )}
                {data.description && <p className="channel-desc">{data.description}</p>}
                {subError && <p className="channel-sub-error">{subError}</p>}
              </div>
              <button
                type="button"
                disabled={subBusy}
                className={
                  data.isSubscribed ? 'music-back-pill glass-surface channel-sub-active' : 'hero-play-pill'
                }
                onClick={() => void handleToggleSub()}
              >
                <span>{subBusy ? 'Updating…' : data.isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {loading && <div className="browse-status">Loading channel…</div>}
      {!loading && error && <div className="browse-status">{error}</div>}

      {data && tabState && (
        <div className="channel-content-wrap">
          <div className="channel-toolbar">
            <div className="channel-tabs-row" role="tablist" aria-label="Channel sections">
              {data.availableTabs.map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={tabState.tab === tabKey}
                  className={`channel-tab-pill ${
                    tabState.tab === tabKey ? 'channel-tab-pill--active' : 'glass-surface'
                  }`}
                  onClick={() => void switchTabOrSort(tabKey, tabKey === 'videos' ? tabState.sort : 'latest')}
                >
                  {CHANNEL_TAB_LABELS[tabKey]}
                </button>
              ))}
            </div>

            {tabState.tab === 'videos' && tabState.availableSorts.length > 1 && (
              <div className="channel-sorts-row" role="group" aria-label="Sort videos">
                {tabState.availableSorts.map((sortKey) => (
                  <button
                    key={sortKey}
                    type="button"
                    className={`playlist-chip ${
                      tabState.sort === sortKey ? 'playlist-chip--active' : ''
                    }`}
                    onClick={() => void switchTabOrSort('videos', sortKey)}
                  >
                    {CHANNEL_SORT_LABELS[sortKey]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {tabError && <div className="browse-status">{tabError}</div>}
          {tabLoading && <div className="browse-status">Loading {CHANNEL_TAB_LABELS[tabState.tab]}…</div>}

          {!tabLoading && tabState.tab === 'playlists' && (
            <>
              {tabState.playlists.length === 0 ? (
                <div className="browse-status">No public playlists on this channel.</div>
              ) : (
                <div className="playlist-grid playlist-grid--padded">
                  {tabState.playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className="playlist-card"
                      onClick={() => onOpenPlaylist?.(pl.id)}
                    >
                      <div className="playlist-thumb-wrap">
                        {pl.thumbnailUrl ? <img src={pl.thumbnailUrl} alt="" /> : <ListVideo size={28} />}
                      </div>
                      <span className="playlist-title">{pl.title}</span>
                      <span className="playlist-sub">{pl.subtitle}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {!tabLoading && tabState.tab !== 'playlists' && (
            <>
              {tabState.items.length === 0 ? (
                <div className="browse-status">
                  No {CHANNEL_TAB_LABELS[tabState.tab].toLowerCase()} found on this channel.
                </div>
              ) : (
                <div className="browse-video-grid">
                  {tabState.items.map((item) => (
                    <VideoGridCard
                      key={item.id}
                      item={item}
                      queued={queuedIds?.has(item.id)}
                      onPlay={onPlay}
                      onAddToQueue={onAddToQueue}
                      onSaveToPlaylist={onSaveToPlaylist}
                      onDownload={onDownload}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {!tabLoading && tabState.hasMore && (
            <div className="channel-load-more-row">
              <button
                type="button"
                className="music-back-pill glass-surface channel-load-more-btn"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                <span>{loadingMore ? 'Loading more…' : 'Load more videos'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
