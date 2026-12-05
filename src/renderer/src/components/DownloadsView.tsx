import { FolderOpen, Pause, Play, RotateCw, Trash2, X } from 'lucide-react'
import { formatBytes } from '@shared/downloadNaming'
import type { DownloadJob, VideoCardItem } from '@shared/types'
import { AppleTvHero } from './AppleTvHero'
import { MediaRow } from './MediaRow'
import './DownloadsView.css'

interface DownloadsViewProps {
  downloads: DownloadJob[]
  isOffline: boolean
  onPlayOffline: (job: DownloadJob) => void
}

function toOfflineCard(job: DownloadJob): VideoCardItem {
  return {
    id: job.videoId,
    title: job.title,
    channelName: `${job.channelName} · ${formatBytes(job.totalBytes)}`,
    publishedText: null,
    thumbnailUrl: job.thumbnailUrl,
    heroThumbnailUrl: job.thumbnailUrl,
    progressFraction:
      job.durationSeconds > 0 ? job.watchPositionSeconds / job.durationSeconds : 0,
    localMediaUrl: `tubio-media://${encodeURIComponent(job.id)}`,
    downloadId: job.id
  }
}

export function DownloadsView({
  downloads,
  isOffline,
  onPlayOffline
}: DownloadsViewProps): React.JSX.Element {
  const completed = downloads.filter((d) => d.status === 'completed')
  const activeAndPaused = downloads.filter(
    (d) => d.status !== 'completed' && d.status !== 'cancelled'
  )

  const videos = completed.filter((d) => d.kind === 'video')
  const audioOnly = completed.filter((d) => d.kind === 'audio')
  const continueItems = completed.filter(
    (d) => d.watchPositionSeconds > 3 && d.durationSeconds > 0 && d.watchPositionSeconds / d.durationSeconds < 0.95
  )

  const totalSize = completed.reduce((acc, d) => acc + (d.totalBytes || 0), 0)
  const heroItems = completed.slice(0, 6).map(toOfflineCard)

  const handlePlayCard = (card: VideoCardItem): void => {
    const match = completed.find((d) => d.id === card.downloadId)
    if (match) onPlayOffline(match)
  }

  return (
    <div className="downloads-page calm-scroll view-fade">
      {heroItems.length > 0 && (
        <AppleTvHero
          items={heroItems}
          activeIndex={0}
          onChangeIndex={() => undefined}
          onPlay={handlePlayCard}
          onDownload={() => undefined}
        />
      )}

      <div className="downloads-header">
        <div>
          <h1 className="downloads-heading">Downloads</h1>
          <p className="downloads-summary">
            {completed.length} saved · {formatBytes(totalSize)} on disk
            {isOffline ? ' · Offline mode' : ''}
          </p>
        </div>
      </div>

      {activeAndPaused.length > 0 && (
        <section className="downloads-queue-section">
          <h2 className="downloads-subhead">Active &amp; Queued</h2>
          <div className="downloads-queue-list">
            {activeAndPaused.map((job) => (
              <div key={job.id} className="downloads-queue-card glass-surface">
                <img src={job.thumbnailUrl} alt="" className="downloads-queue-thumb" />
                <div className="downloads-queue-info">
                  <div className="downloads-queue-title">{job.title}</div>
                  <div className="downloads-queue-meta">
                    <span>{job.stageText}</span>
                    {job.totalBytes > 0 && (
                      <span>
                        {formatBytes(job.downloadedBytes)} / {formatBytes(job.totalBytes)}
                      </span>
                    )}
                    {job.speedBytesPerSec > 0 && (
                      <span>{formatBytes(job.speedBytesPerSec)}/s</span>
                    )}
                  </div>
                  {job.errorMessage && (
                    <div className="downloads-queue-error">{job.errorMessage}</div>
                  )}
                  <div className="downloads-progress-bar">
                    <div
                      className="downloads-progress-fill"
                      style={{ width: `${Math.round(job.progress * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="downloads-queue-actions">
                  {job.status === 'downloading' ? (
                    <button
                      type="button"
                      className="downloads-action-btn"
                      aria-label="Pause download"
                      onClick={() => void window.tubio.pauseDownload(job.id)}
                    >
                      <Pause size={15} />
                    </button>
                  ) : job.status === 'paused' ? (
                    <button
                      type="button"
                      className="downloads-action-btn"
                      aria-label="Resume download"
                      onClick={() => void window.tubio.resumeDownload(job.id)}
                    >
                      <Play size={15} />
                    </button>
                  ) : job.status === 'error' ? (
                    <button
                      type="button"
                      className="downloads-action-btn"
                      aria-label="Retry download"
                      onClick={() => void window.tubio.retryDownload(job.id)}
                    >
                      <RotateCw size={15} />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="downloads-action-btn"
                    aria-label="Cancel download"
                    onClick={() => void window.tubio.cancelDownload(job.id)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {continueItems.length > 0 && (
        <MediaRow
          title="Continue Watching Offline"
          items={continueItems.map(toOfflineCard)}
          onPlay={handlePlayCard}
        />
      )}

      {videos.length > 0 && (
        <MediaRow
          title="Downloaded Videos"
          items={videos.map(toOfflineCard)}
          onPlay={handlePlayCard}
        />
      )}

      {audioOnly.length > 0 && (
        <MediaRow
          title="Downloaded Audio"
          items={audioOnly.map(toOfflineCard)}
          onPlay={handlePlayCard}
        />
      )}

      {completed.length > 0 && (
        <section className="downloads-manage-section">
          <h2 className="downloads-subhead">Saved Files</h2>
          <div className="downloads-saved-list">
            {completed.map((job) => (
              <div key={job.id} className="downloads-saved-row">
                <button
                  type="button"
                  className="downloads-saved-play"
                  onClick={() => onPlayOffline(job)}
                >
                  <img src={job.thumbnailUrl} alt="" className="downloads-saved-thumb" />
                  <div className="downloads-saved-meta">
                    <span className="downloads-saved-title">{job.title}</span>
                    <span className="downloads-saved-sub">
                      {job.channelName} · {job.qualityLabel} · {formatBytes(job.totalBytes)}
                    </span>
                  </div>
                </button>
                <div className="downloads-saved-actions">
                  {!isInAppLibrary(job.outputPath) && (
                    <button
                      type="button"
                      className="downloads-action-btn"
                      aria-label="Open in folder"
                      onClick={() => void window.tubio.showItemInFolder(job.outputPath)}
                    >
                      <FolderOpen size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="downloads-action-btn"
                    aria-label="Delete download"
                    onClick={() => void window.tubio.deleteDownload(job.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {downloads.length === 0 && (
        <div className="downloads-empty">
          <p>No downloads yet. Click the download button on any video or song to save it offline.</p>
        </div>
      )}
    </div>
  )
}

/** Files in Tubio's private offline library stay in the app (no Finder/Explorer shortcut). */
function isInAppLibrary(outputPath: string): boolean {
  return /[\\/]Offline Library[\\/]/.test(outputPath)
}
