import { useEffect, useState } from 'react'
import {
  ChevronDown,
  Clock,
  Compass,
  Download,
  Home,
  ListVideo,
  Music2,
  Search,
  Settings,
  Tv,
  User
} from 'lucide-react'
import { getStrings } from '@shared/i18n'
import type { AppLocale, DownloadJob, NavSectionId, PlatformInfo, Profile } from '@shared/types'
import { IS_TV } from '../utils/tvNavigation'
import './Sidebar.css'

interface SidebarProps {
  activeNav: NavSectionId
  profile: Profile
  platformInfo: PlatformInfo
  locale: AppLocale
  downloads: DownloadJob[]
  onSelectNav: (nav: NavSectionId) => void
  onSwitchProfile: () => void
}

const MORE_ITEMS: NavSectionId[] = ['live', 'gaming', 'news', 'sports']

/**
 * Floating glass sidebar. Collapsed it is a slim rail of icon bubbles; on hover or keyboard
 * focus it widens over the content (no layout shift), like a TV sidebar.
 */
export function Sidebar({
  activeNav,
  profile,
  platformInfo,
  locale,
  downloads,
  onSelectNav,
  onSwitchProfile
}: SidebarProps): React.JSX.Element {
  const s = getStrings(locale)
  const isMac = platformInfo.platform === 'darwin'
  const isGuest = profile.kind === 'guest'
  const [moreOpen, setMoreOpen] = useState(MORE_ITEMS.includes(activeNav))
  const clock = useClock(locale)

  const active = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'muxing' || d.status === 'queued'
  )
  const progress = active.length > 0 ? active.reduce((n, d) => n + d.progress, 0) / active.length : 0

  const moreLabels: Record<string, string> = {
    music: s.music,
    live: s.live,
    gaming: s.gaming,
    news: s.news,
    sports: s.sports
  }

  return (
    <aside className={`tv-sidebar ${isMac ? 'tv-sidebar--mac' : ''}`} aria-label="Primary navigation">
      <div className="tv-sidebar-panel">
        <button type="button" className="tv-side-profile" onClick={onSwitchProfile} title={s.switchProfile}>
          <span className="tv-side-avatar" style={isGuest ? undefined : { backgroundColor: profile.avatarColor }}>
            {isGuest ? (
              <User size={16} strokeWidth={2} />
            ) : profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt="" />
            ) : (
              <span>{profile.name.slice(0, 1).toUpperCase()}</span>
            )}
          </span>
          <span className="tv-side-label tv-side-profile-name">{profile.name}</span>
          <span className="tv-side-label tv-side-clock">{clock}</span>
        </button>

        <nav className="tv-side-nav">
          <Item active={activeNav === 'search'} icon={<Search size={17} />} label={s.search} onClick={() => onSelectNav('search')} />
          <Item active={activeNav === 'home'} icon={<Home size={17} />} label={s.home} onClick={() => onSelectNav('home')} />
          <Item
            active={activeNav === 'subscriptions'}
            icon={<Tv size={17} />}
            label={s.subscriptions}
            onClick={() => onSelectNav('subscriptions')}
          />
          <Item
            active={activeNav === 'music'}
            icon={<Music2 size={17} />}
            label={s.music}
            onClick={() => onSelectNav('music')}
          />

          <div className="tv-side-group">{s.libraryGroup}</div>
          <Item active={activeNav === 'history'} icon={<Clock size={17} />} label={s.history} onClick={() => onSelectNav('history')} />
          <Item
            active={activeNav === 'playlists'}
            icon={<ListVideo size={17} />}
            label={s.playlists}
            onClick={() => onSelectNav('playlists')}
          />
          {!IS_TV && (
            <Item
              active={activeNav === 'downloads'}
              icon={
                active.length > 0 ? (
                  <ProgressRing value={progress} />
                ) : (
                  <Download size={17} />
                )
              }
              label={s.downloads}
              trailing={active.length > 0 ? `${Math.round(progress * 100)}%` : undefined}
              onClick={() => onSelectNav('downloads')}
            />
          )}

          <div className="tv-side-group">{s.exploreGroup}</div>
          <Item
            active={MORE_ITEMS.includes(activeNav) && !moreOpen}
            icon={<Compass size={17} />}
            label="More"
            trailing={<ChevronDown size={15} className={moreOpen ? 'tv-side-chev--open' : ''} />}
            onClick={() => setMoreOpen((v) => !v)}
          />
          {moreOpen && (
            <div className="tv-side-sub">
              {MORE_ITEMS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`tv-side-sub-btn ${activeNav === id ? 'tv-side-sub-btn--active' : ''}`}
                  onClick={() => onSelectNav(id)}
                >
                  {moreLabels[id]}
                </button>
              ))}
            </div>
          )}
          <Item
            active={activeNav === 'settings'}
            icon={<Settings size={17} />}
            label={s.settings}
            onClick={() => onSelectNav('settings')}
          />
        </nav>
      </div>
    </aside>
  )
}

function Item({
  active,
  icon,
  label,
  trailing,
  onClick
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  trailing?: React.ReactNode
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`tv-side-item ${active ? 'tv-side-item--active' : ''}`}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      onClick={onClick}
    >
      <span className="tv-side-bubble">{icon}</span>
      <span className="tv-side-label">{label}</span>
      {trailing && <span className="tv-side-label tv-side-trailing">{trailing}</span>}
    </button>
  )
}

function ProgressRing({ value }: { value: number }): React.JSX.Element {
  const r = 7
  const c = 2 * Math.PI * r
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))}
        transform="rotate(-90 9 9)"
      />
    </svg>
  )
}

function useClock(locale: AppLocale): string {
  const fmt = (): string =>
    new Date().toLocaleTimeString(locale === 'de' ? 'de-DE' : undefined, {
      hour: '2-digit',
      minute: '2-digit'
    })
  const [now, setNow] = useState(fmt)
  useEffect(() => {
    const t = setInterval(() => setNow(fmt()), 20_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale])
  return now
}
