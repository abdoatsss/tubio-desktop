import { useState } from 'react'
import { FolderOpen, Music2, Pause, Play, RotateCw, Trash2, Video, X } from 'lucide-react'
import { formatBytes } from '@shared/downloadNaming'
import type { DownloadJob, VideoCardItem } from '@shared/types'
import { AppleTvHero } from './AppleTvHero'
import { MediaRow } from './MediaRow'
import './DownloadsView.css'

type DownloadsFilterTab = 'all' | 'music' | 'videos'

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
      job.kind === 'video' && job.durationSeconds > 0
        ? job.watchPositionSeconds / job.durationSeconds
        : 0,
    localMediaUrl: `tubio-media://${encodeURIComponent(job.id)}`,
    downloadId: job.id
  }
}

export function DownloadsView({
  downloads,
  isOffline,
  onPlayOffline
}: DownloadsViewProps): React.JSX.Element {
  const [tab, setTab] = useState<DownloadsFilterTab>('all')

  const completed = downloads.filter((d) => d.status === 'completed')
  const activeAndPaused = downloads.filter(
    (d) => d.status !== 'completed' && d.status !== 'cancelled'
  )

  const videos = completed.filter((d) => d.kind === 'video')
  const musicTracks = completed.filter((d) => d.kind === 'audio')
  const continueItems = videos.filter(
    (d) =>
      d.watchPositionSeconds > 3 &&
      d.durationSeconds > 0 &&
      d.watchPositionSeconds / d.durationSeconds < 0.95
  )

  const filteredActive =
    tab === 'music'
      ? activeAndPaused.filter((d) => d.kind === 'audio')
      : tab === 'videos'
        ? activeAndPaused.filter((d) => d.kind === 'video')
        : activeAndPaused

  const filteredSaved =
    tab === 'music' ? musicTracks : tab === 'videos' ? videos : completed

  const heroPool = tab === 'music' ? musicTracks : tab === 'videos' ? videos : completed
  const totalSize = filteredSaved.reduce((acc, d) => acc + (d.totalBytes || 0), 0)
  const heroItems = heroPool.slice(0, 6).map(toOfflineCard)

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
        <div className="downloads-header-row">
          <div>
            <h1 className="downloads-heading">Downloads</h1>
            <p className="downloads-summary">
              {filteredSaved.length} saved · {formatBytes(totalSize)} on disk
              {isOffline ? ' · Offline mode' : ''}
            </p>
          </div>

          <div className="downloads-filter-tabs" role="tablist" aria-label="Download category">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className={`music-hub-tab ${
                tab === 'all' ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => setTab('all')}
            >
              <span>All ({completed.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'music'}
              className={`music-hub-tab ${
                tab === 'music' ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => setTab('music')}
            >
              <Music2 size={14} />
              <span>Music ({musicTracks.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'videos'}
              className={`music-hub-tab ${
                tab === 'videos' ? 'music-hub-tab--active' : 'glass-surface'
              }`}
              onClick={() => setTab('videos')}
            >
              <Video size={14} />
              <span>Videos ({videos.length})</span>
            </button>
          </div>
        </div>
      </div>

      {filteredActive.length > 0 && (
        <section className="downloads-queue-section">
          <h2 className="downloads-subhead">Active &amp; Queued</h2>
          <div className="downloads-queue-list">
            {filteredActive.map((job) => (
              <div key={job.id} className="downloads-queue-card glass-surface">
                <img
                  src={job.thumbnailUrl}
                  alt=""
                  className={
                    job.kind === 'audio'
                      ? 'downloads-queue-thumb downloads-queue-thumb--square'
                      : 'downloads-queue-thumb'
                  }
                />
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

      {tab !== 'music' && continueItems.length > 0 && (
        <MediaRow
          title="Continue Watching Offline"
          items={continueItems.map(toOfflineCard)}
          onPlay={handlePlayCard}
        />
      )}

      {tab !== 'music' && videos.length > 0 && (
        <MediaRow
          title="Downloaded Videos"
          items={videos.map(toOfflineCard)}
          onPlay={handlePlayCard}
        />
      )}

      {tab !== 'videos' && musicTracks.length > 0 && (
        <section className="downloads-music-section">
          <h2 className="downloads-subhead downloads-music-head">Downloaded Music</h2>
          <div className="downloads-music-grid">
            {musicTracks.map((job) => (
              <button
                key={job.id}
                type="button"
                className="music-card downloads-music-card"
                onClick={() => onPlayOffline(job)}
              >
                <div className="music-card-art-wrap">
                  <img src={job.thumbnailUrl} alt={job.title} className="music-card-art" />
                </div>
                <span className="music-card-title">{job.title}</span>
                <span className="music-card-sub">
                  {job.channelName} · {formatBytes(job.totalBytes)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {filteredSaved.length > 0 && (
        <section className="downloads-manage-section">
          <h2 className="downloads-subhead">
            {tab === 'music' ? 'Saved Audio Files' : tab === 'videos' ? 'Saved Video Files' : 'Saved Files'}
          </h2>
          <div className="downloads-saved-list">
            {filteredSaved.map((job) => (
              <div key={job.id} className="downloads-saved-row">
                <button
                  type="button"
                  className="downloads-saved-play"
                  onClick={() => onPlayOffline(job)}
                >
                  <img
                    src={job.thumbnailUrl}
                    alt=""
                    className={
                      job.kind === 'audio'
                        ? 'downloads-saved-thumb downloads-saved-thumb--square'
                        : 'downloads-saved-thumb'
                    }
                  />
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

      {filteredSaved.length === 0 && filteredActive.length === 0 && (
        <div className="downloads-empty">
          <p>
            {tab === 'music'
              ? 'No music downloaded yet. Download any song from Tubio Music to save high-quality audio and its album cover.'
              : tab === 'videos'
                ? 'No videos downloaded yet. Click the download button on any video to save it offline.'
                : 'No downloads yet. Click the download button on any video or song to save it offline.'}
          </p>
        </div>
      )}
    </div>
  )
}

/** Files in Tubio's private offline library stay in the app (no Finder/Explorer shortcut). */
function isInAppLibrary(outputPath: string): boolean {
  return /[\\/]Offline Library[\\/]/.test(outputPath)
}
