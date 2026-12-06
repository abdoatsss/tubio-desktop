import { FolderOpen, LogOut, UserPlus } from 'lucide-react'
import type { AppSettings, Profile } from '@shared/types'
import { IS_TV } from '../utils/tvNavigation'
import './SettingsView.css'

interface SettingsViewProps {
  profile: Profile
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
  onSwitchProfile: () => void
  onSignIn: () => void
  onSignOut: (profileId: string) => void
}

export function SettingsView({
  profile,
  settings,
  onUpdate,
  onSwitchProfile,
  onSignIn,
  onSignOut
}: SettingsViewProps): React.JSX.Element {
  return (
    <div className="settings-page calm-scroll view-fade">
      <div className="browse-header">
        <h1 className="browse-heading">Settings</h1>
      </div>

      <div className="settings-sections">
        <section className="settings-group glass-surface">
          <h2 className="settings-group-title">Appearance &amp; Navigation</h2>

          <div className="settings-row">
            <div>
              <div className="settings-label">Language</div>
              <div className="settings-desc">Interface language</div>
            </div>
            <select
              className="settings-select"
              value={settings.locale}
              onChange={(e) => onUpdate({ locale: e.target.value as 'en' | 'de' })}
            >
              <option value="en">English</option>
              <option value="de">Deutsch</option>
            </select>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-label">Card density</div>
              <div className="settings-desc">Horizontal shelf card size</div>
            </div>
            <select
              className="settings-select"
              value={settings.cardSize}
              onChange={(e) => onUpdate({ cardSize: e.target.value as 'compact' | 'comfortable' })}
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>

          {!IS_TV && (
          <div className="settings-row">
            <div>
              <div className="settings-label">TV Mode</div>
              <div className="settings-desc">Scale UI typography for HDMI TV viewing</div>
            </div>
            <input
              type="checkbox"
              checked={settings.tvMode}
              onChange={(e) => onUpdate({ tvMode: e.target.checked })}
            />
          </div>
          )}
        </section>

        <section className="settings-group glass-surface">
          <h2 className="settings-group-title">Playback &amp; SponsorBlock</h2>

          <div className="settings-row">
            <div>
              <div className="settings-label">Default quality</div>
              <div className="settings-desc">Target resolution after fast 1080p start</div>
            </div>
            <select
              className="settings-select"
              value={settings.defaultQuality}
              onChange={(e) => onUpdate({ defaultQuality: e.target.value })}
            >
              <option value="2160p">4K (2160p)</option>
              <option value="1440p">1440p</option>
              <option value="1080p">1080p</option>
              <option value="720p">720p</option>
            </select>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-label">SponsorBlock</div>
              <div className="settings-desc">Skip sponsored segments automatically and mark chapters</div>
            </div>
            <input
              type="checkbox"
              checked={settings.sponsorBlockEnabled}
              onChange={(e) => onUpdate({ sponsorBlockEnabled: e.target.checked })}
            />
          </div>
        </section>

        {!IS_TV && (
        <section className="settings-group glass-surface">
          <h2 className="settings-group-title">Downloads</h2>

          <div className="settings-row">
            <div>
              <div className="settings-label">Where downloads are kept</div>
              <div className="settings-desc">
                {settings.downloadFolder
                  ? settings.downloadFolder
                  : 'Inside Tubio only — private to the app, not in your Downloads folder'}
              </div>
            </div>
            <div className="settings-actions">
              {settings.downloadFolder && (
                <button
                  type="button"
                  className="settings-pill"
                  onClick={() => onUpdate({ downloadFolder: '' })}
                >
                  <span>Keep in Tubio</span>
                </button>
              )}
              <button
                type="button"
                className="settings-pill"
                onClick={() =>
                  void window.tubio.pickFolder().then((chosen) => {
                    if (chosen) onUpdate({ downloadFolder: chosen })
                  })
                }
              >
                <FolderOpen size={14} />
                <span>{settings.downloadFolder ? 'Change' : 'Use a folder'}</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-label">Download quality</div>
              <div className="settings-desc">
                {settings.askDownloadQuality
                  ? 'Choose each time you download'
                  : 'Downloads start right away in this quality'}
              </div>
            </div>
            <select
              className="settings-select"
              value={settings.askDownloadQuality ? 'ask' : settings.defaultDownloadQuality}
              onChange={(e) =>
                onUpdate(
                  e.target.value === 'ask'
                    ? { askDownloadQuality: true }
                    : { askDownloadQuality: false, defaultDownloadQuality: e.target.value }
                )
              }
            >
              <option value="ask">Ask every time</option>
              <option value="best">Best available</option>
              <option value="2160p">4K</option>
              <option value="1440p">1440p</option>
              <option value="1080p">1080p</option>
              <option value="720p">720p</option>
              <option value="480p">480p</option>
              <option value="audio">Audio only</option>
            </select>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-label">Parallel downloads</div>
              <div className="settings-desc">Simultaneous queued items</div>
            </div>
            <select
              className="settings-select"
              value={settings.parallelDownloads}
              onChange={(e) => onUpdate({ parallelDownloads: Number(e.target.value) })}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </div>

          <div className="settings-row">
            <div>
              <div className="settings-label">Connections per file</div>
              <div className="settings-desc">Concurrent HTTP range chunks</div>
            </div>
            <select
              className="settings-select"
              value={settings.chunksPerFile}
              onChange={(e) => onUpdate({ chunksPerFile: Number(e.target.value) })}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={6}>6</option>
            </select>
          </div>
        </section>
        )}

        <section className="settings-group glass-surface">
          <h2 className="settings-group-title">Account</h2>
          <div className="settings-row">
            <div>
              <div className="settings-label">{profile.name}</div>
              <div className="settings-desc">
                {profile.kind === 'google' ? profile.handle ?? 'Google Account' : 'Guest profile'}
              </div>
            </div>
            <div className="settings-account-actions">
              <button type="button" className="settings-pill" onClick={onSwitchProfile}>
                Switch profile
              </button>
              {profile.kind === 'guest' ? (
                <button type="button" className="hero-play-pill" onClick={onSignIn}>
                  <UserPlus size={14} />
                  <span>Sign in</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="settings-pill"
                  onClick={() => onSignOut(profile.id)}
                >
                  <LogOut size={14} />
                  <span>Sign out</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
