import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, Disc3, Play, Search } from 'lucide-react'
import type {
  MusicHomeResult,
  MusicItem,
  MusicPlaylistResult,
  MusicSection
} from '@shared/types'
import './MusicView.css'

interface MusicViewProps {
  profileId: string
  onPlayTrack: (track: MusicItem, queue: MusicItem[], initialMode: 'song' | 'video') => void
}

export function MusicView({ profileId, onPlayTrack }: MusicViewProps): React.JSX.Element {
  const [home, setHome] = useState<MusicHomeResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<MusicSection[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [openPlaylist, setOpenPlaylist] = useState<MusicPlaylistResult | null>(null)

  const loadHome = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await window.tubio.getMusicHome(profileId)
      setHome(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load YouTube Music.')
    } finally {
      setLoading(false)
    }
  }, [profileId])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await window.tubio.getMusicHome(profileId)
        if (!cancelled) setHome(res)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load YouTube Music.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [profileId])

  const handleSearch = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!query.trim()) {
      setSearchResults(null)
      return
    }
    setSearching(true)
    try {
      const res = await window.tubio.searchMusic(profileId, query.trim())
      setSearchResults(res)
    } finally {
      setSearching(false)
    }
  }

  const handleItemClick = async (item: MusicItem, sectionItems: MusicItem[]): Promise<void> => {
    if (item.kind === 'playlist' || item.kind === 'album') {
      setLoading(true)
      try {
        const pl = await window.tubio.getMusicPlaylist(profileId, item.playlistId ?? item.id)
        setOpenPlaylist(pl)
      } finally {
        setLoading(false)
      }
      return
    }
    const queue = sectionItems.filter((x) => x.kind === 'song' || x.kind === 'video')
    onPlayTrack(item, queue, item.kind === 'video' ? 'video' : 'song')
  }

  if (openPlaylist) {
    return (
      <div className="music-page calm-scroll view-fade">
        <div className="music-playlist-hero">
          {openPlaylist.thumbnailUrl && (
            <img src={openPlaylist.thumbnailUrl} alt="" className="music-playlist-bg" />
          )}
          <div className="music-playlist-scrim" />
          <div className="music-playlist-head">
            <button
              type="button"
              className="music-back-pill glass-surface"
              onClick={() => setOpenPlaylist(null)}
            >
              <ArrowLeft size={16} strokeWidth={2} />
              <span>Music</span>
            </button>

            <div className="music-playlist-meta-row">
              {openPlaylist.thumbnailUrl && (
                <img
                  src={openPlaylist.thumbnailUrl}
                  alt={openPlaylist.title}
                  className="music-playlist-cover"
                />
              )}
              <div>
                <p className="music-eyebrow">{openPlaylist.subtitle}</p>
                <h1 className="music-playlist-title">{openPlaylist.title}</h1>
                {openPlaylist.tracks[0] && (
                  <button
                    type="button"
                    className="hero-play-pill"
                    onClick={() => {
                      const first = openPlaylist.tracks[0]
                      if (first) onPlayTrack(first, openPlaylist.tracks, 'song')
                    }}
                  >
                    <Play size={15} fill="currentColor" strokeWidth={0} />
                    <span>Play All</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="music-track-list">
          {openPlaylist.tracks.map((track, idx) => (
            <button
              key={`${track.id}-${idx}`}
              type="button"
              className="music-track-row"
              onClick={() => onPlayTrack(track, openPlaylist.tracks, 'song')}
            >
              <span className="music-track-num">{idx + 1}</span>
              <img src={track.thumbnailUrl} alt="" className="music-track-thumb" />
              <div className="music-track-info">
                <span className="music-track-title">{track.title}</span>
                <span className="music-track-sub">{track.subtitle}</span>
              </div>
              <Play size={16} className="music-track-play" />
            </button>
          ))}
        </div>
      </div>
    )
  }

  const sections = searchResults ?? home?.sections ?? []
  const heroCandidate =
    sections
      .flatMap((s) => s.items)
      .find((i) => i.thumbnailUrl.length > 0) ?? null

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
              <p className="music-eyebrow">YouTube Music</p>
              <h1 className="music-title">Listen Now</h1>
            </div>

            <form className="music-search-form glass-surface" onSubmit={(e) => void handleSearch(e)}>
              <Search size={15} strokeWidth={2} />
              <input
                type="search"
                placeholder="Search songs, artists, music videos…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  if (!e.target.value.trim()) setSearchResults(null)
                }}
              />
              {searching && <Disc3 size={15} className="music-spin" />}
            </form>
          </div>
        </div>
      </div>

      {error && (
        <div className="page-state-card glass-surface">
          <p>{error}</p>
          <button type="button" className="hero-play-pill" onClick={() => void loadHome()}>
            Retry
          </button>
        </div>
      )}

      {loading && sections.length === 0 && (
        <div className="music-loading-grid">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="music-skeleton-card" />
          ))}
        </div>
      )}

      {sections.map((section) => (
        <section key={section.id} className="music-section">
          <div className="music-section-head">
            <h2 className="music-section-title">{section.title}</h2>
            <ChevronRight size={17} className="music-section-chevron" />
          </div>
          <div className="music-row-track">
            {section.items.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                className={`music-card ${item.kind === 'video' ? 'music-card--wide' : ''}`}
                onClick={() => void handleItemClick(item, section.items)}
              >
                <div
                  className={`music-card-art-wrap ${
                    item.kind === 'video' ? 'music-card-art-wrap--wide' : ''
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
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
