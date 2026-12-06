import { useState } from 'react'
import { BookmarkPlus, ChevronLeft, ChevronRight, Download, Play } from 'lucide-react'
import type { VideoCardItem } from '@shared/types'
import './AppleTvHero.css'

interface AppleTvHeroProps {
  items: VideoCardItem[]
  activeIndex: number
  onChangeIndex: (next: number) => void
  onPlay: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onOpenChannel?: (channelId: string) => void
}

export function AppleTvHero({
  items,
  activeIndex,
  onChangeIndex,
  onPlay,
  onDownload,
  onSaveToPlaylist,
  onOpenChannel
}: AppleTvHeroProps): React.JSX.Element | null {
  const [fallbackIds, setFallbackIds] = useState<Record<string, boolean>>({})

  if (items.length === 0) return null

  const safeIndex = Math.min(Math.max(0, activeIndex), items.length - 1)
  const item = items[safeIndex]
  if (!item) return null

  const artUrl =
    !fallbackIds[item.id] && item.heroThumbnailUrl
      ? item.heroThumbnailUrl
      : item.thumbnailUrl

  const step = (delta: number): void => {
    const count = Math.min(items.length, 8)
    onChangeIndex((safeIndex + delta + count) % count)
  }

  return (
    <section className="hero-stage" aria-label="Featured">
      <img
        key={item.id}
        src={artUrl}
        alt=""
        className="hero-artwork"
        onError={() => setFallbackIds((prev) => ({ ...prev, [item.id]: true }))}
      />

      <div className="hero-scrim-bottom" aria-hidden="true" />
      <div className="hero-scrim-left" aria-hidden="true" />

      {items.length > 1 && (
        <>
          <button
            type="button"
            className="hero-arrow hero-arrow--left"
            aria-label="Previous featured video"
            onClick={() => step(-1)}
          >
            <ChevronLeft size={24} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="hero-arrow hero-arrow--right"
            aria-label="Next featured video"
            onClick={() => step(1)}
          >
            <ChevronRight size={24} strokeWidth={1.8} />
          </button>
        </>
      )}

      <div className="hero-content">
        <button
          type="button"
          className="hero-channel-line"
          onClick={() => {
            if (item.channelId && onOpenChannel) onOpenChannel(item.channelId)
          }}
        >
          {item.channelName}
          {item.publishedText ? ` · ${item.publishedText}` : ''}
        </button>

        <h1 className="hero-title">{item.title}</h1>

        {item.description && <p className="hero-desc">{item.description}</p>}

        <div className="hero-actions">
          <button
            type="button"
            className="hero-play-pill"
            data-tv-autofocus="true"
            onClick={() => onPlay(item)}
          >
            <Play size={16} fill="currentColor" strokeWidth={0} />
            <span>Play</span>
          </button>

          {onSaveToPlaylist && (
            <button
              type="button"
              className="hero-circle-btn glass-surface"
              aria-label="Save to playlist"
              title="Save to playlist"
              onClick={() => onSaveToPlaylist(item)}
            >
              <BookmarkPlus size={17} strokeWidth={2} />
            </button>
          )}

          {onDownload && (
            <button
              type="button"
              className="hero-circle-btn glass-surface"
              aria-label="Download video"
              onClick={() => onDownload(item)}
            >
              <Download size={17} strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {items.length > 1 && (
        <div className="hero-dots" role="tablist" aria-label="Featured slides" data-tv-skip="true">
          {items.slice(0, 8).map((slide, idx) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={idx === safeIndex}
              aria-label={`Slide ${idx + 1}`}
              className={`hero-dot ${idx === safeIndex ? 'hero-dot--active' : ''}`}
              onClick={() => onChangeIndex(idx)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
