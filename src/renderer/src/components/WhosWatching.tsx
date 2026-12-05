import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, User } from 'lucide-react'
import type { Profile } from '@shared/types'
import wordmarkWhiteUrl from '../assets/brand/tubio-wordmark-white.svg'
import { findSpatialCandidate, isNavDirection } from '../utils/spatialNavigation'
import './WhosWatching.css'

interface WhosWatchingProps {
  profiles: Profile[]
  onSelectProfile: (profile: Profile) => void
  onAddProfile: () => void
  onRemoveProfile: (profileId: string) => void
}

export function WhosWatching({
  profiles,
  onSelectProfile,
  onAddProfile,
  onRemoveProfile
}: WhosWatchingProps): React.JSX.Element {
  const rowRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)

  useEffect(() => {
    const first = rowRef.current?.querySelector<HTMLElement>('[data-spatial-item="true"]')
    first?.focus()
  }, [profiles.length])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!rowRef.current || !isNavDirection(event.key)) return
    const current = document.activeElement
    if (!(current instanceof HTMLElement) || !rowRef.current.contains(current)) return

    const candidate = findSpatialCandidate(rowRef.current, current, event.key)
    if (!candidate) return

    event.preventDefault()
    const items = Array.from(
      rowRef.current.querySelectorAll<HTMLElement>('[data-spatial-item="true"]')
    )
    const idx = items.indexOf(candidate)
    if (idx >= 0) setActiveIndex(idx)
    candidate.focus()
    candidate.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  return (
    <main className="who-screen view-fade" aria-label="Profile selector">
      <div className="who-backdrop" aria-hidden="true" />

      <div className="who-content">
        <img src={wordmarkWhiteUrl} alt="Tubio" className="who-logo" />

        <h1 className="who-heading">Who&apos;s watching?</h1>

        <div
          ref={rowRef}
          className="who-grid"
          role="listbox"
          aria-label="Profiles"
          onKeyDown={handleKeyDown}
        >
          {profiles.map((profile, index) => {
            const isGuest = profile.kind === 'guest'
            const isConfirming = confirmRemoveId === profile.id
            return (
              <div key={profile.id} className="who-slot">
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  data-spatial-item="true"
                  tabIndex={index === activeIndex ? 0 : -1}
                  className="who-card"
                  onFocus={() => setActiveIndex(index)}
                  onClick={() => onSelectProfile(profile)}
                >
                  <span
                    className={`who-disc ${isGuest ? 'who-disc--guest' : ''}`}
                    style={isGuest ? undefined : { backgroundColor: profile.avatarColor }}
                  >
                    {isGuest ? (
                      <User size={46} strokeWidth={1.8} className="who-guest-icon" />
                    ) : profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt={profile.name}
                        className="who-avatar-img"
                      />
                    ) : (
                      <span className="who-avatar-initial">
                        {profile.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span className="who-name">{profile.name}</span>
                  {profile.handle && (
                    <span className="who-handle">{profile.handle}</span>
                  )}
                </button>

                {!isGuest && (
                  <button
                    type="button"
                    className={`who-remove-btn ${isConfirming ? 'who-remove-btn--confirm' : ''}`}
                    aria-label={
                      isConfirming
                        ? `Confirm sign out ${profile.name}`
                        : `Sign out ${profile.name}`
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      if (isConfirming) {
                        setConfirmRemoveId(null)
                        onRemoveProfile(profile.id)
                      } else {
                        setConfirmRemoveId(profile.id)
                      }
                    }}
                    onBlur={() => {
                      if (isConfirming) setConfirmRemoveId(null)
                    }}
                  >
                    <Trash2 size={13} strokeWidth={2} />
                    <span>{isConfirming ? 'Confirm sign out' : 'Sign out'}</span>
                  </button>
                )}
              </div>
            )
          })}

          <div className="who-slot">
            <button
              type="button"
              role="option"
              aria-selected={activeIndex === profiles.length}
              data-spatial-item="true"
              tabIndex={activeIndex === profiles.length ? 0 : -1}
              className="who-card"
              onFocus={() => setActiveIndex(profiles.length)}
              onClick={onAddProfile}
            >
              <span className="who-disc who-disc--add">
                <Plus size={44} strokeWidth={1.75} />
              </span>
              <span className="who-name who-name--muted">Add profile</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}
