import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Plus, UserPlus, X } from 'lucide-react'
import type { PlaylistSummary, Profile, VideoCardItem } from '@shared/types'
import './DownloadDialog.css'
import './PlaylistPickerDialog.css'

type PlaylistPrivacy = 'PRIVATE' | 'UNLISTED' | 'PUBLIC'

interface PlaylistPickerDialogProps {
  profile: Profile
  video: VideoCardItem | null
  onClose: () => void
  onSignIn: () => void
  onSaved?: (playlistTitle: string) => void
}

export function PlaylistPickerDialog({
  profile,
  video,
  onClose,
  onSignIn,
  onSaved
}: PlaylistPickerDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestKey = video ? `${profile.id}:${video.id}` : ''
  const [listState, setListState] = useState<{
    key: string
    playlists: PlaylistSummary[]
    error: string | null
  }>({ key: '', playlists: [], error: null })
  const [savingId, setSavingId] = useState<string | null>(null)
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [newTitle, setNewTitle] = useState('')
  const [privacy, setPrivacy] = useState<PlaylistPrivacy>('PRIVATE')
  const [creating, setCreating] = useState(false)

  const isGuest = profile.kind === 'guest'

  useEffect(() => {
    if (!video || isGuest) return
    let cancelled = false
    void window.tubio
      .getPlaylists(profile.id)
      .then((list) => {
        if (!cancelled) {
          setListState({
            key: requestKey,
            playlists: list.filter((pl) => pl.id !== 'LL'),
            error: null
          })
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setListState({
            key: requestKey,
            playlists: [],
            error: err instanceof Error ? err.message : 'Unable to load playlists.'
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [isGuest, profile.id, requestKey, video])

  const loading = !isGuest && Boolean(video) && listState.key !== requestKey
  const playlists = listState.playlists
  const error = listState.error

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (video && !dialog.open) dialog.showModal()
    else if (!video && dialog.open) dialog.close()
  }, [video])

  const handleSaveToPlaylist = async (pl: PlaylistSummary): Promise<void> => {
    if (!video || savingId || creating) return
    setSavingId(pl.id)
    setListState((prev) => ({ ...prev, error: null }))
    try {
      await window.tubio.addVideoToPlaylist(profile.id, pl.id, video.id)
      setSavedIds((prev) => {
        const next = new Set(prev)
        next.add(pl.id)
        return next
      })
      onSaved?.(pl.title)
    } catch (err) {
      setListState((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to save video to playlist.'
      }))
    } finally {
      setSavingId(null)
    }
  }

  const handleCreateAndSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = newTitle.trim()
    if (!video || !trimmed || creating) return
    setCreating(true)
    setListState((prev) => ({ ...prev, error: null }))
    try {
      const created = await window.tubio.createPlaylist(profile.id, {
        title: trimmed,
        videoIds: [video.id],
        privacy
      })
      setListState((prev) => ({ ...prev, playlists: [created, ...prev.playlists] }))
      setSavedIds((prev) => {
        const next = new Set(prev)
        next.add(created.id)
        return next
      })
      setNewTitle('')
      onSaved?.(created.title)
    } catch (err) {
      setListState((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to create playlist.'
      }))
    } finally {
      setCreating(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dl-dialog"
      aria-labelledby="pl-picker-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
    >
      <div className="dl-card glass-surface">
        <div className="dl-hero">
          {video?.thumbnailUrl && <img src={video.thumbnailUrl} alt="" className="dl-hero-img" />}
          <div className="dl-hero-shade" />
          <button type="button" className="dl-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
          <div className="dl-hero-text">
            <h2 id="pl-picker-title" className="dl-title">
              {video?.title ?? 'Save to playlist'}
            </h2>
            <span className="dl-channel">{video?.channelName}</span>
          </div>
        </div>

        <div className="dl-body">
          {isGuest ? (
            <div className="pl-guest-box">
              <p className="pl-guest-text">
                Sign in with Google to save videos to Watch Later or create YouTube playlists.
              </p>
              <button
                type="button"
                className="dl-primary"
                onClick={() => {
                  onClose()
                  onSignIn()
                }}
              >
                <UserPlus size={15} />
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <>
              <span className="dl-section-label">Save to playlist</span>

              {loading && (
                <div className="dl-loading">
                  <LoaderCircle size={18} className="signin-spin" />
                  <span>Loading your playlists…</span>
                </div>
              )}

              {error && <p className="dl-error">{error}</p>}

              {!loading && playlists.length > 0 && (
                <div className="pl-picker-list calm-scroll">
                  {playlists.map((pl) => {
                    const isSaved = savedIds.has(pl.id)
                    const isBusy = savingId === pl.id
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        className={`pl-picker-row ${isSaved ? 'pl-picker-row--saved' : ''}`}
                        disabled={Boolean(savingId)}
                        onClick={() => void handleSaveToPlaylist(pl)}
                      >
                        <div className="pl-picker-row-info">
                          <span className="pl-picker-row-title">{pl.title}</span>
                          <span className="pl-picker-row-sub">{pl.subtitle}</span>
                        </div>
                        {isBusy ? (
                          <LoaderCircle size={15} className="signin-spin" />
                        ) : isSaved ? (
                          <Check size={16} strokeWidth={2.4} />
                        ) : (
                          <Plus size={16} strokeWidth={2.1} />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="pl-picker-divider" />

              <span className="dl-section-label">Or create new playlist</span>
              <form className="pl-create-form" onSubmit={(e) => void handleCreateAndSave(e)}>
                <input
                  type="text"
                  className="pl-create-input"
                  placeholder="Playlist name…"
                  maxLength={120}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
                <div className="pl-create-controls">
                  <div className="pl-privacy-group" role="group" aria-label="Playlist visibility">
                    {(['PRIVATE', 'UNLISTED', 'PUBLIC'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className={`pl-privacy-chip ${
                          privacy === opt ? 'pl-privacy-chip--active' : ''
                        }`}
                        onClick={() => setPrivacy(opt)}
                      >
                        {opt === 'PRIVATE' ? 'Private' : opt === 'UNLISTED' ? 'Unlisted' : 'Public'}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    className="dl-primary"
                    disabled={!newTitle.trim() || creating}
                  >
                    <Plus size={15} />
                    <span>{creating ? 'Creating…' : 'Create & Save'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
