import { useRef } from 'react'
import { BookmarkPlus, Check, ChevronLeft, ChevronRight, Download, ListPlus } from 'lucide-react'
import { formatSubtitleLine } from '@shared/feedMapper'
import type { VideoCardItem } from '@shared/types'
import './MediaRow.css'

interface MediaRowProps {
  title: string
  items: VideoCardItem[]
  cardSize?: 'compact' | 'comfortable'
  queuedIds?: ReadonlySet<string>
  onPlay: (item: VideoCardItem) => void
  onAddToQueue?: (item: VideoCardItem) => void
  onSaveToPlaylist?: (item: VideoCardItem) => void
  onDownload?: (item: VideoCardItem) => void
  onFocusItem?: (item: VideoCardItem) => void
  onPrefetch?: (item: VideoCardItem) => void
  onHeaderClick?: () => void
}

export function MediaRow({
  title,
  items,
  cardSize = 'comfortable',
  queuedIds,
  onPlay,
  onAddToQueue,
  onSaveToPlaylist,
  onDownload,
  onFocusItem,
  onPrefetch,
  onHeaderClick
}: MediaRowProps): React.JSX.Element | null {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  if (items.length === 0) return null

  const scrollByPage = (direction: -1 | 1): void => {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ left: direction * Math.max(480, el.clientWidth * 0.78), behavior: 'smooth' })
  }

  const schedulePrefetch = (item: VideoCardItem): void => {
    if (!onPrefetch || item.localMediaUrl) return
    if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current)
    prefetchTimerRef.current = setTimeout(() => {
      onPrefetch(item)
    }, 380)
  }

  const cancelPrefetch = (): void => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current)
      prefetchTimerRef.current = null
    }
  }

  return (
    <section className="media-row">
      <div className="media-row-head">
        {onHeaderClick ? (
          <button type="button" className="media-row-title-btn" onClick={onHeaderClick}>
            <span>{title}</span>
            <ChevronRight size={18} strokeWidth={2.2} />
          </button>
        ) : (
          <h2 className="media-row-title">{title}</h2>
        )}

        <div className="media-row-arrows">
          <button
            type="button"
            className="media-row-arrow"
            aria-label={`Scroll ${title} left`}
            onClick={() => scrollByPage(-1)}
          >
            <ChevronLeft size={16} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="media-row-arrow"
            aria-label={`Scroll ${title} right`}
            onClick={() => scrollByPage(1)}
          >
            <ChevronRight size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className={`media-row-track ${
          cardSize === 'compact' ? 'media-row-track--compact' : ''
        }`}
      >
        {items.map((item) => (
          <div key={item.id} className="media-card-slot">
            <button
              type="button"
              data-spatial-item="true"
              className="media-card"
              onMouseEnter={() => {
                onFocusItem?.(item)
                schedulePrefetch(item)
              }}
              onMouseLeave={cancelPrefetch}
              onFocus={() => {
                onFocusItem?.(item)
                schedulePrefetch(item)
              }}
              onBlur={cancelPrefetch}
              onClick={() => onPlay(item)}
            >
              <div className="media-card-thumb-wrap">
                <img
                  src={item.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="media-card-thumb"
                />
                {typeof item.progressFraction === 'number' && item.progressFraction > 0.02 && (
                  <div className="media-card-progress-track">
                    <div
                      className="media-card-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.round(item.progressFraction * 100))}%`
                      }}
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

            {(onAddToQueue || (onSaveToPlaylist && !item.localMediaUrl) || (onDownload && !item.localMediaUrl)) && (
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
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
