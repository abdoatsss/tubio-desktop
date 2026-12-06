import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  BookmarkPlus,
  Check,
  Compass,
  Disc3,
  Download,
  Heart,
  Library,
  ListPlus,
  ListVideo,
  Music2,
  Play,
  Plus,
  Radio,
  Search,
  Shuffle,
  Sparkles
} from 'lucide-react'
import type {
  MusicAlbumResult,
  MusicArtistPageData,
  MusicArtistSummary,
  MusicExploreResult,
  MusicHomeResult,
  MusicItem,
  MusicLibraryData,
  MusicListeningStats,
  MusicPlaylistResult,
  MusicSearchResult,
  VideoCardItem
} from '@shared/types'
import './MusicView.css'

type MusicSubTab = 'home' | 'explore' | 'library' | 'stats'
type SearchFilterTab = 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists'

type DetailPage =
  | { kind: 'playlist'; data: MusicPlaylistResult }
  | { kind: 'album'; data: MusicAlbumResult }
  | { kind: 'artist'; data: MusicArtistPageData }
  | null

interface MusicViewProps {
  profileId: string
  openArtistRequest?: { id: string; nonce: number } | null
  queuedIds?: ReadonlySet<string>
  onPlayTrack: (track: MusicItem, queue: MusicItem[], initialMode: 'song' | 'video') => void
  onStartRadio?: (track: MusicItem) => void
  onAddToQueue?: (video: VideoCardItem) => void
  onSaveToPlaylist?: (video: VideoCardItem) => void
  onDownload?: (video: VideoCardItem) => void
  onOpenYouTubePlaylist?: (playlistId: string) => void
}

function toVideoCard(item: MusicItem): VideoCardItem {
  return {
    id: item.id,
    title: item.title,
    channelName: item.artistName || item.subtitle,
    channelId: item.artistId ?? null,
    publishedText: item.albumTitle ?? null,
    thumbnailUrl: item.thumbnailUrl,
    durationSeconds: item.durationSeconds
  }
}

function formatListeningDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`
}

function shuffleTracks(list: MusicItem[]): MusicItem[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]!
    arr[j] = tmp!
  }
  return arr
}

export function MusicView({
  profileId,
  openArtistRequest,
  queuedIds,
  onPlayTrack,
  onStartRadio,
  onAddToQueue,
  onSaveToPlaylist,
  onDownload,
  onOpenYouTubePlaylist
}: MusicViewProps): React.JSX.Element {
  const [subTab, setSubTab] = useState<MusicSubTab>('home')
  const [homeState, setHomeState] = useState<{
    key: string
    data: MusicHomeResult | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const [exploreData, setExploreData] = useState<MusicExploreResult | null>(null)
  const [exploreLoading, setExploreLoading] = useState(false)
  const [libraryData, setLibraryData] = useState<MusicLibraryData | null>(null)
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [statsData, setStatsData] = useState<MusicListeningStats | null>(null)

  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<MusicSearchResult | null>(null)
  const [searchFilter, setSearchFilter] = useState<SearchFilterTab>('all')
  const [searching, setSearching] = useState(false)

  const [detailStack, setDetailStack] = useState<DetailPage[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [subBusy, setSubBusy] = useState(false)
  const [subError, setSubError] = useState<string | null>(null)

  const [createPlOpen, setCreatePlOpen] = useState(false)
  const [newPlTitle, setNewPlTitle] = useState('')
  const [creatingPl, setCreatingPl] = useState(false)

  const detail = detailStack[detailStack.length - 1] ?? null

  const pushDetail = useCallback((page: Exclude<DetailPage, null>) => {
    setSubError(null)
    setDetailStack((prev) => [...prev, page])
  }, [])

  const openArtist = useCallback(
    async (artistId: string) => {
      setDetailLoading(true)
      setSubError(null)
      try {
        const artist = await window.tubio.getMusicArtist(profileId, artistId)
        pushDetail({ kind: 'artist', data: artist })
      } finally {
        setDetailLoading(false)
      }
    },
    [profileId, pushDetail]
  )

  const openAlbum = useCallback(
    async (albumId: string) => {
      setDetailLoading(true)
      try {
        const album = await window.tubio.getMusicAlbum(profileId, albumId)
        pushDetail({ kind: 'album', data: album })
      } finally {
        setDetailLoading(false)
      }
    },
    [profileId, pushDetail]
  )

  const openPlaylist = useCallback(
    async (playlistId: string) => {
      setDetailLoading(true)
      try {
        const pl = await window.tubio.getMusicPlaylist(profileId, playlistId)
        pushDetail({ kind: 'playlist', data: pl })
      } finally {
        setDetailLoading(false)
      }
    },
    [profileId, pushDetail]
  )

  useEffect(() => {
    if (!openArtistRequest?.id) return
    const timer = setTimeout(() => {
      void openArtist(openArtistRequest.id)
    }, 0)
    return () => clearTimeout(timer)
  }, [openArtist, openArtistRequest])

  useEffect(() => {
    let cancelled = false
    void window.tubio
      .getMusicHome(profileId)
      .then((res) => {
        if (!cancelled) setHomeState({ key: profileId, data: res, error: null })
      })
      .catch((err) => {
        if (!cancelled) {
          setHomeState({
            key: profileId,
            data: null,
            error: err instanceof Error ? err.message : 'Unable to load YouTube Music.'
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [profileId])

  const loadExplore = useCallback(async () => {
    setExploreLoading(true)
    try {
      const res = await window.tubio.getMusicExplore(profileId)
      setExploreData(res)
    } finally {
      setExploreLoading(false)
    }
  }, [profileId])

  const loadLibrary = useCallback(async () => {
    setLibraryLoading(true)
    try {
      const res = await window.tubio.getMusicLibrary(profileId)
      setLibraryData(res)
    } finally {
      setLibraryLoading(false)
    }
  }, [profileId])

  const loadStats = useCallback(async () => {
    const res = await window.tubio.getMusicStats(profileId)
    setStatsData(res)
  }, [profileId])

  const handleSelectSubTab = (next: MusicSubTab): void => {
    setSubTab(next)
    setDetailStack([])
    setSearchResults(null)
    if (next === 'explore' && !exploreData && !exploreLoading) {
      void loadExplore()
    } else if (next === 'library' && !libraryLoading) {
      void loadLibrary()
    } else if (next === 'stats') {
      void loadStats()
    }
  }

  const handleSearch = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!query.trim()) {
      setSearchResults(null)
      return
    }
    setSearching(true)
    setDetailStack([])
    try {
      const res = await window.tubio.searchMusicDetailed(profileId, query.trim())
      setSearchResults(res)
      setSearchFilter('all')
    } finally {
      setSearching(false)
    }
  }

  const handleItemClick = async (item: MusicItem, sectionItems: MusicItem[]): Promise<void> => {
    if (item.kind === 'album') {
      await openAlbum(item.playlistId ?? item.id)
      return
    }
    if (item.kind === 'playlist') {
      await openPlaylist(item.playlistId ?? item.id)
      return
    }
    const queue = sectionItems.filter((x) => x.kind === 'song' || x.kind === 'video')
    onPlayTrack(item, queue.length > 0 ? queue : [item], item.kind === 'video' ? 'video' : 'song')
  }

  const handleToggleArtistSubscribe = async (artist: MusicArtistPageData): Promise<void> => {
    const targetChannelId = artist.channelId || artist.id
    if (!targetChannelId || subBusy) return
    setSubBusy(true)
    setSubError(null)
    try {
      const next = await window.tubio.toggleSubscribe(
        profileId,
        targetChannelId,
        !artist.isSubscribed
      )
      setDetailStack((prev) =>
        prev.map((entry) =>
          entry?.kind === 'artist' && entry.data.id === artist.id
            ? { kind: 'artist', data: { ...entry.data, isSubscribed: next } }
            : entry
        )
      )
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Unable to update subscription.')
    } finally {
      setSubBusy(false)
    }
  }

  const handleCreateLibraryPlaylist = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = newPlTitle.trim()
    if (!trimmed || creatingPl) return
    setCreatingPl(true)
    try {
      const created = await window.tubio.createPlaylist(profileId, {
        title: trimmed,
        privacy: 'PRIVATE'
      })
      setLibraryData((prev) =>
        prev ? { ...prev, playlists: [created, ...prev.playlists] } : prev
      )
      setNewPlTitle('')
      setCreatePlOpen(false)
    } finally {
      setCreatingPl(false)
    }
  }

  const homeLoading = homeState.key !== profileId
  const home = homeLoading ? null : homeState.data
  const homeError = homeLoading ? null : homeState.error

  const renderTrackRow = (track: MusicItem, idx: number, queueSource: MusicItem[]): React.JSX.Element => {
    const asCard = toVideoCard(track)
    const isQueued = queuedIds?.has(track.id)
    return (
      <div key={`${track.id}-${idx}`} className="music-track-row-wrap">
        <button
          type="button"
          className="music-track-row"
          onClick={() =>
            onPlayTrack(track, queueSource, track.kind === 'video' ? 'video' : 'song')
          }
        >
          <span className="music-track-num">{idx + 1}</span>
          <img src={track.thumbnailUrl} alt="" className="music-track-thumb" />
          <div className="music-track-info">
            <span className="music-track-title">{track.title}</span>
            <span className="music-track-sub">{track.subtitle}</span>
          </div>
          {track.durationText && <span className="music-track-dur">{track.durationText}</span>}
          <Play size={16} className="music-track-play" />
        </button>

        <div className="music-track-actions">
          {onStartRadio && (
            <button
              type="button"
              className="music-row-icon-btn"
              title="Start radio"
              aria-label={`Start radio from ${track.title}`}
              onClick={() => onStartRadio(track)}
            >
              <Radio size={14} />
            </button>
          )}
          {onAddToQueue && (
            <button
              type="button"
              className={`music-row-icon-btn ${isQueued ? 'music-row-icon-btn--active' : ''}`}
              title={isQueued ? 'In queue' : 'Add to queue'}
              aria-label={isQueued ? 'In queue' : `Add ${track.title} to queue`}
              onClick={() => onAddToQueue(asCard)}
            >
              {isQueued ? <Check size={14} /> : <ListPlus size={14} />}
            </button>
          )}
          {onSaveToPlaylist && (
            <button
              type="button"
              className="music-row-icon-btn"
              title="Save to playlist"
              aria-label={`Save ${track.title} to playlist`}
              onClick={() => onSaveToPlaylist(asCard)}
            >
              <BookmarkPlus size={14} />
            </button>
          )}
          {onDownload && (
            <button
              type="button"
              className="music-row-icon-btn"
              title="Download"
              aria-label={`Download ${track.title}`}
              onClick={() => onDownload(asCard)}
            >
              <Download size={14} />
            </button>
          )}
        </div>
      </div>
    )
  }

  const renderShelfRow = (title: string, items: MusicItem[], rowKey: string): React.JSX.Element | null => {
    if (items.length === 0) return null
    const lowerTitle = title.toLowerCase()
    const isVideoShelf =
      rowKey === 'exp-videos' ||
      rowKey === 'sr-videos' ||
      lowerTitle.includes('video') ||
      lowerTitle.includes('live performance')
    return (
      <section key={rowKey} className="music-section">
        <div className="music-section-head">
          <h2 className="music-section-title">{title}</h2>
        </div>
        <div className="music-row-track">
          {items.map((item, idx) => (
            <div
              key={`${item.id}-${idx}`}
              className={`music-card-slot ${isVideoShelf ? 'music-card--wide' : ''}`}
            >
              <button
                type="button"
                className={`music-card ${isVideoShelf ? 'music-card--wide' : ''}`}
                onClick={() => void handleItemClick(item, items)}
              >
                <div
                  className={`music-card-art-wrap ${
                    isVideoShelf ? 'music-card-art-wrap--wide' : ''
                  }`}
                >
                  <img
                    src={item.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="music-card-art"
                  />
                </div>
                <span className="music-card-title">{item.title}</span>
                <span className="music-card-sub">{item.subtitle}</span>
              </button>

              {(item.kind === 'song' || item.kind === 'video') && (
                <div className="music-card-overlay-actions">
                  {onStartRadio && (
                    <button
                      type="button"
                      className="media-card-action-btn glass-surface"
                      title="Start radio"
                      aria-label={`Start radio from ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onStartRadio(item)
                      }}
                    >
                      <Radio size={13} />
                    </button>
                  )}
                  {onSaveToPlaylist && (
                    <button
                      type="button"
                      className="media-card-action-btn glass-surface"
                      title="Save to playlist"
                      aria-label={`Save ${item.title} to playlist`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSaveToPlaylist(toVideoCard(item))
                      }}
                    >
                      <BookmarkPlus size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    )
  }

  const renderArtistCards = (artists: MusicArtistSummary[]): React.JSX.Element => (
    <div className="music-row-track">
      {artists.map((artist) => (
        <button
          key={artist.id}
          type="button"
          className="music-artist-card"
          onClick={() => void openArtist(artist.id)}
        >
          <div className="music-artist-avatar-wrap">
            {artist.thumbnailUrl ? (
              <img src={artist.thumbnailUrl} alt={artist.name} />
            ) : (
              <Music2 size={28} />
            )}
          </div>
          <span className="music-card-title">{artist.name}</span>
          {artist.subtitle && <span className="music-card-sub">{artist.subtitle}</span>}
        </button>
      ))}
    </div>
  )

  if (detail?.kind === 'album' || detail?.kind === 'playlist') {
    const isAlbum = detail.kind === 'album'
    const tracks = detail.data.tracks
    return (
      <div className="music-page calm-scroll view-fade">
        <div className="music-playlist-hero">
          {detail.data.thumbnailUrl && (
            <img src={detail.data.thumbnailUrl} alt="" className="music-playlist-bg" />
          )}
          <div className="music-playlist-scrim" />
          <div className="music-playlist-head">
            <button
              type="button"
              className="music-back-pill glass-surface"
              onClick={() => setDetailStack((prev) => prev.slice(0, -1))}
            >
              <ArrowLeft size={16} strokeWidth={2} />
              <span>Back</span>
            </button>

            <div className="music-playlist-meta-row">
              {detail.data.thumbnailUrl && (
                <img
                  src={detail.data.thumbnailUrl}
                  alt={detail.data.title}
                  className="music-playlist-cover"
                />
              )}
              <div>
                <p className="music-eyebrow">{detail.data.subtitle}</p>
                <h1 className="music-playlist-title">{detail.data.title}</h1>
                {isAlbum && (
                  <p className="music-album-artist-line">
                    {detail.data.artistId ? (
                      <button
                        type="button"
                        className="music-artist-inline-link"
                        onClick={() => {
                          if (detail.data.artistId) void openArtist(detail.data.artistId)
                        }}
                      >
                        {detail.data.artistName}
                      </button>
                    ) : (
                      <span>{detail.data.artistName}</span>
                    )}
                    {detail.data.year ? ` · ${detail.data.year}` : ''}
                  </p>
                )}

                {tracks[0] && (
                  <div className="music-detail-actions">
                    <button
                      type="button"
                      className="hero-play-pill"
                      onClick={() => {
                        const first = tracks[0]
                        if (first) onPlayTrack(first, tracks, 'song')
                      }}
                    >
                      <Play size={15} fill="currentColor" strokeWidth={0} />
                      <span>Play All</span>
                    </button>

                    <button
                      type="button"
                      className="music-back-pill glass-surface music-action-pill-lg"
                      onClick={() => {
                        const shuffled = shuffleTracks(tracks)
                        const first = shuffled[0]
                        if (first) onPlayTrack(first, shuffled, 'song')
                      }}
                    >
                      <Shuffle size={15} />
                      <span>Shuffle</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="music-track-list">
          {tracks.map((track, idx) => renderTrackRow(track, idx, tracks))}
        </div>
      </div>
    )
  }

  if (detail?.kind === 'artist') {
    const artist = detail.data
    return (
      <div className="music-page calm-scroll view-fade">
        <div className="music-playlist-hero music-artist-hero">
          {artist.bannerUrl && <img src={artist.bannerUrl} alt="" className="music-playlist-bg" />}
          <div className="music-playlist-scrim" />
          <div className="music-playlist-head">
            <button
              type="button"
              className="music-back-pill glass-surface"
              onClick={() => setDetailStack((prev) => prev.slice(0, -1))}
            >
              <ArrowLeft size={16} strokeWidth={2} />
              <span>Back</span>
            </button>

            <div className="music-playlist-meta-row">
              {artist.avatarUrl && (
                <img
                  src={artist.avatarUrl}
                  alt={artist.name}
                  className="music-playlist-cover music-artist-hero-avatar"
                />
              )}
              <div className="music-artist-hero-meta">
                {artist.subscriberText && <p className="music-eyebrow">{artist.subscriberText}</p>}
                <h1 className="music-playlist-title">{artist.name}</h1>
                {artist.description && (
                  <p className="music-artist-desc">{artist.description}</p>
                )}
                {subError && <p className="channel-sub-error">{subError}</p>}

                <div className="music-detail-actions">
                  {artist.topSongs[0] && (
                    <button
                      type="button"
                      className="hero-play-pill"
                      onClick={() => {
                        const first = artist.topSongs[0]
                        if (first) onPlayTrack(first, artist.topSongs, 'song')
                      }}
                    >
                      <Play size={15} fill="currentColor" strokeWidth={0} />
                      <span>Play</span>
                    </button>
                  )}

                  {artist.topSongs.length > 1 && (
                    <button
                      type="button"
                      className="music-back-pill glass-surface music-action-pill-lg"
                      onClick={() => {
                        const shuffled = shuffleTracks(artist.topSongs)
                        const first = shuffled[0]
                        if (first) onPlayTrack(first, shuffled, 'song')
                      }}
                    >
                      <Shuffle size={15} />
                      <span>Shuffle</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={subBusy}
                    className={
                      artist.isSubscribed
                        ? 'music-back-pill glass-surface music-action-pill-lg'
                        : 'hero-play-pill'
                    }
                    onClick={() => void handleToggleArtistSubscribe(artist)}
                  >
                    <span>
                      {subBusy ? 'Updating…' : artist.isSubscribed ? 'Subscribed' : 'Subscribe'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {artist.topSongs.length > 0 && (
          <section className="music-section">
            <div className="music-section-head">
              <h2 className="music-section-title">Top Songs</h2>
            </div>
            <div className="music-track-list">
              {artist.topSongs.map((track, idx) => renderTrackRow(track, idx, artist.topSongs))}
            </div>
          </section>
        )}

        {artist.sections.map((sec, idx) =>
          sec.relatedArtists.length > 0 ? (
            <section key={`${sec.title}-${idx}`} className="music-section">
              <div className="music-section-head">
                <h2 className="music-section-title">{sec.title}</h2>
              </div>
              {renderArtistCards(sec.relatedArtists)}
            </section>
          ) : (
            renderShelfRow(sec.title, sec.items, `artist-sec-${idx}`)
          )
        )}
      </div>
    )
  }

  const heroCandidate =
    home?.sections.flatMap((s) => s.items).find((i) => i.thumbnailUrl.length > 0) ?? null

  const moodCategoryOpen = async (mood: { id: string; title: string; params: string }): Promise<void> => {
    const browseId = mood.id.split(':')[0] || 'FEmusic_moods_and_genres_category'
    setDetailLoading(true)
    try {
      const pl = await window.tubio.getMusicMoodCategory(profileId, {
        browseId,
        params: mood.params,
        title: mood.title
      })
      pushDetail({ kind: 'playlist', data: pl })
    } finally {
      setDetailLoading(false)
    }
  }

  const searchTabCounts = searchResults
    ? {
        songs: searchResults.songs.length,
        videos: searchResults.videos.length,
        albums: searchResults.albums.length,
        artists: searchResults.artists.length,
        playlists: searchResults.playlists.length
      }
    : null

  return (
    <div className="music-page calm-scroll view-fade">
      <div className="music-hero">
        {heroCandidate && (
          <img src={heroCandidate.thumbnailUrl} alt="" className="music-hero-bg" />
        )}
        <div className="music-hero-scrim" />
        <div className="music-hero-inner">
          <div className="music-hero-top">
            <div>
              <p className="music-eyebrow">Tubio Music</p>
              <h1 className="music-title">
                {subTab === 'home'
                  ? 'Listen Now'
                  : subTab === 'explore'
                    ? 'Explore'
                    : subTab === 'library'
                      ? 'Your Library'
                      : 'Listening Stats'}
              </h1>
            </div>

            <form className="music-search-form glass-surface" onSubmit={(e) => void handleSearch(e)}>
              <Search size={15} strokeWidth={2} />
              <input
                type="search"
                placeholder="Search songs, artists, albums, playlists…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  if (!e.target.value.trim()) setSearchResults(null)
                }}
              />
              {searching && <Disc3 size={15} className="music-spin" />}
            </form>
          </div>

          <div className="music-hub-tabs" role="tablist" aria-label="Music sections">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'home' && !searchResults}
              className={`music-hub-tab ${
                subTab === 'home' && !searchResults ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => handleSelectSubTab('home')}
            >
              <Sparkles size={14} />
              <span>Listen Now</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'explore' && !searchResults}
              className={`music-hub-tab ${
                subTab === 'explore' && !searchResults ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => handleSelectSubTab('explore')}
            >
              <Compass size={14} />
              <span>Explore</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'library' && !searchResults}
              className={`music-hub-tab ${
                subTab === 'library' && !searchResults ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => handleSelectSubTab('library')}
            >
              <Library size={14} />
              <span>Library</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'stats' && !searchResults}
              className={`music-hub-tab ${
                subTab === 'stats' && !searchResults ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => handleSelectSubTab('stats')}
            >
              <BarChart3 size={14} />
              <span>Stats</span>
            </button>
          </div>
        </div>
      </div>

      {detailLoading && (
        <div className="browse-status">
          <Disc3 size={16} className="music-spin" /> Loading…
        </div>
      )}

      {searchResults ? (
        <div className="music-search-results">
          <div className="music-search-filters">
            {(['all', 'songs', 'artists', 'albums', 'videos', 'playlists'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`playlist-chip ${searchFilter === tab ? 'playlist-chip--active' : ''}`}
                onClick={() => setSearchFilter(tab)}
              >
                {tab === 'all'
                  ? 'All'
                  : `${tab[0]!.toUpperCase() + tab.slice(1)} (${
                      searchTabCounts ? searchTabCounts[tab] : 0
                    })`}
              </button>
            ))}
          </div>

          {(searchFilter === 'all' || searchFilter === 'artists') &&
            searchResults.artists.length > 0 && (
              <section className="music-section">
                <div className="music-section-head">
                  <h2 className="music-section-title">Artists</h2>
                </div>
                {renderArtistCards(searchResults.artists)}
              </section>
            )}

          {(searchFilter === 'all' || searchFilter === 'songs') &&
            searchResults.songs.length > 0 && (
              <section className="music-section">
                <div className="music-section-head">
                  <h2 className="music-section-title">Songs</h2>
                </div>
                <div className="music-track-list">
                  {searchResults.songs
                    .slice(0, searchFilter === 'songs' ? 20 : 8)
                    .map((song, idx) => renderTrackRow(song, idx, searchResults.songs))}
                </div>
              </section>
            )}

          {(searchFilter === 'all' || searchFilter === 'albums') &&
            renderShelfRow('Albums', searchResults.albums, 'sr-albums')}

          {(searchFilter === 'all' || searchFilter === 'videos') &&
            renderShelfRow('Music Videos', searchResults.videos, 'sr-videos')}

          {(searchFilter === 'all' || searchFilter === 'playlists') &&
            renderShelfRow('Playlists', searchResults.playlists, 'sr-playlists')}
        </div>
      ) : subTab === 'home' ? (
        <>
          {homeError && (
            <div className="page-state-card glass-surface">
              <p>{homeError}</p>
            </div>
          )}

          {homeLoading && !home && (
            <div className="music-loading-grid">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div key={idx} className="music-skeleton-card" />
              ))}
            </div>
          )}

          {home && home.quickPicks.length > 0 && (
            <section className="music-section">
              <div className="music-section-head">
                <h2 className="music-section-title">Quick Picks</h2>
              </div>
              <div className="music-quick-picks-grid">
                {home.quickPicks.map((item) => (
                  <div key={item.id} className="music-quick-tile glass-surface">
                    <button
                      type="button"
                      className="music-quick-main"
                      onClick={() => onPlayTrack(item, home.quickPicks, 'song')}
                    >
                      <img src={item.thumbnailUrl} alt="" className="music-quick-thumb" />
                      <div className="music-quick-meta">
                        <span className="music-track-title">{item.title}</span>
                        <span className="music-track-sub">{item.artistName}</span>
                      </div>
                    </button>
                    <div className="music-quick-actions">
                      {onStartRadio && (
                        <button
                          type="button"
                          className="music-row-icon-btn"
                          title="Start radio"
                          onClick={() => onStartRadio(item)}
                        >
                          <Radio size={13} />
                        </button>
                      )}
                      {onSaveToPlaylist && (
                        <button
                          type="button"
                          className="music-row-icon-btn"
                          title="Save to playlist"
                          onClick={() => onSaveToPlaylist(toVideoCard(item))}
                        >
                          <BookmarkPlus size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {home?.sections.map((section) =>
            renderShelfRow(section.title, section.items, section.id)
          )}
        </>
      ) : subTab === 'explore' ? (
        <>
          {exploreLoading && !exploreData && (
            <div className="music-loading-grid">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="music-skeleton-card" />
              ))}
            </div>
          )}

          {exploreData && (
            <>
              {exploreData.moods.length > 0 && (
                <section className="music-section">
                  <div className="music-section-head">
                    <h2 className="music-section-title">Moods & Genres</h2>
                  </div>
                  <div className="music-moods-grid">
                    {exploreData.moods.slice(0, 24).map((mood) => (
                      <button
                        key={mood.id}
                        type="button"
                        className="music-mood-pill glass-surface"
                        style={
                          mood.accentColor
                            ? { borderLeft: `4px solid ${mood.accentColor}` }
                            : undefined
                        }
                        onClick={() => void moodCategoryOpen(mood)}
                      >
                        <span>{mood.title}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {renderShelfRow('New Albums & Singles', exploreData.newReleases, 'exp-albums')}

              {exploreData.trending.length > 0 && (
                <section className="music-section">
                  <div className="music-section-head">
                    <h2 className="music-section-title">Charts & Trending</h2>
                  </div>
                  <div className="music-track-list">
                    {exploreData.trending
                      .slice(0, 12)
                      .map((track, idx) => renderTrackRow(track, idx, exploreData.trending))}
                  </div>
                </section>
              )}

              {renderShelfRow('New Music Videos', exploreData.newVideos, 'exp-videos')}
            </>
          )}
        </>
      ) : subTab === 'library' ? (
        <>
          {libraryLoading && !libraryData && (
            <div className="browse-status">Loading your Music library…</div>
          )}

          {libraryData && (
            <div className="music-library-wrap">
              {!libraryData.signedIn && (
                <div className="browse-guest-strip glass-surface">
                  <span>
                    Sign in with Google to sync your Liked Songs and YouTube playlists directly into
                    Tubio Music.
                  </span>
                </div>
              )}

              {libraryData.likedSongs.length > 0 && (
                <section className="music-section">
                  <div className="music-section-head music-section-head--between">
                    <div className="music-section-title-group">
                      <Heart size={18} fill="currentColor" />
                      <h2 className="music-section-title">Liked Songs</h2>
                    </div>
                    <button
                      type="button"
                      className="hero-play-pill"
                      onClick={() => {
                        const first = libraryData.likedSongs[0]
                        if (first) onPlayTrack(first, libraryData.likedSongs, 'song')
                      }}
                    >
                      <Play size={14} fill="currentColor" strokeWidth={0} />
                      <span>Play Liked</span>
                    </button>
                  </div>
                  <div className="music-track-list">
                    {libraryData.likedSongs
                      .slice(0, 15)
                      .map((song, idx) => renderTrackRow(song, idx, libraryData.likedSongs))}
                  </div>
                </section>
              )}

              <section className="music-section">
                <div className="music-section-head music-section-head--between">
                  <h2 className="music-section-title">Your Playlists</h2>
                  {libraryData.signedIn && (
                    <button
                      type="button"
                      className="music-back-pill glass-surface"
                      onClick={() => setCreatePlOpen((v) => !v)}
                    >
                      <Plus size={14} />
                      <span>New playlist</span>
                    </button>
                  )}
                </div>

                {createPlOpen && (
                  <form
                    className="playlist-create-card glass-surface music-inline-create"
                    onSubmit={(e) => void handleCreateLibraryPlaylist(e)}
                  >
                    <input
                      type="text"
                      className="playlist-create-input"
                      placeholder="Playlist name…"
                      value={newPlTitle}
                      onChange={(e) => setNewPlTitle(e.target.value)}
                    />
                    <div className="playlist-create-submit">
                      <button
                        type="button"
                        className="playlist-chip"
                        onClick={() => setCreatePlOpen(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="hero-play-pill"
                        disabled={!newPlTitle.trim() || creatingPl}
                      >
                        <span>{creatingPl ? 'Creating…' : 'Create'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {libraryData.playlists.length === 0 ? (
                  <div className="browse-status">
                    {libraryData.signedIn
                      ? 'No playlists saved yet.'
                      : 'Sign in with Google to view and edit your YouTube playlists.'}
                  </div>
                ) : (
                  <div className="playlist-grid playlist-grid--padded">
                    {libraryData.playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className="playlist-card"
                        onClick={() => {
                          if (pl.id === 'WL' || pl.id === 'LL') {
                            onOpenYouTubePlaylist?.(pl.id)
                          } else {
                            void openPlaylist(pl.id)
                          }
                        }}
                      >
                        <div className="playlist-thumb-wrap">
                          {pl.thumbnailUrl ? (
                            <img src={pl.thumbnailUrl} alt="" />
                          ) : (
                            <ListVideo size={26} />
                          )}
                        </div>
                        <span className="playlist-title">{pl.title}</span>
                        <span className="playlist-sub">{pl.subtitle}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {libraryData.recentlyPlayed.length > 0 &&
                renderShelfRow('Recently Played', libraryData.recentlyPlayed, 'lib-recent')}
            </div>
          )}
        </>
      ) : (
        <div className="music-stats-wrap">
          {!statsData || statsData.totalPlays === 0 ? (
            <div className="browse-status">
              Play music in Tubio Music to see your listening time, top songs, and top artists.
            </div>
          ) : (
            <>
              <div className="music-stats-summary">
                <div className="music-stat-card glass-surface">
                  <span className="music-stat-label">Tracks Played</span>
                  <span className="music-stat-value">{statsData.totalPlays}</span>
                </div>
                <div className="music-stat-card glass-surface">
                  <span className="music-stat-label">Listening Time</span>
                  <span className="music-stat-value">
                    {formatListeningDuration(statsData.totalSeconds)}
                  </span>
                </div>
                <div className="music-stat-card glass-surface">
                  <span className="music-stat-label">Top Artist</span>
                  <span className="music-stat-value">
                    {statsData.topArtists[0]?.artistName ?? '—'}
                  </span>
                </div>
              </div>

              {statsData.topArtists.length > 0 && (
                <section className="music-section">
                  <div className="music-section-head">
                    <h2 className="music-section-title">Top Artists</h2>
                  </div>
                  <div className="music-row-track">
                    {statsData.topArtists.map((a) => (
                      <button
                        key={a.artistName}
                        type="button"
                        className="music-artist-card"
                        onClick={() => {
                          if (a.artistId) void openArtist(a.artistId)
                        }}
                      >
                        <div className="music-artist-avatar-wrap">
                          {a.thumbnailUrl ? <img src={a.thumbnailUrl} alt="" /> : <Music2 size={24} />}
                        </div>
                        <span className="music-card-title">{a.artistName}</span>
                        <span className="music-card-sub">
                          {a.playCount} {a.playCount === 1 ? 'play' : 'plays'}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {statsData.topSongs.length > 0 && (
                <section className="music-section">
                  <div className="music-section-head">
                    <h2 className="music-section-title">Most Played Songs</h2>
                  </div>
                  <div className="music-track-list">
                    {statsData.topSongs.map((entry, idx) =>
                      renderTrackRow(
                        {
                          ...entry.track,
                          subtitle: `${entry.track.artistName} · ${entry.playCount} ${
                            entry.playCount === 1 ? 'play' : 'plays'
                          }`
                        },
                        idx,
                        statsData.topSongs.map((s) => s.track)
                      )
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
