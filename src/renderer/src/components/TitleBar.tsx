import { Minus, Square, Copy, X } from 'lucide-react'
import type { PlatformInfo } from '@shared/types'
import './TitleBar.css'

interface TitleBarProps {
  platformInfo: PlatformInfo
}

export function TitleBar({ platformInfo }: TitleBarProps): React.JSX.Element {
  const isMac = platformInfo.platform === 'darwin'

  return (
    <header className="titlebar" aria-label="Window controls">
      <div className={`titlebar-drag ${isMac ? 'titlebar-drag--mac' : ''}`} />
      {!isMac && (
        <div className="titlebar-win-controls">
          <button
            type="button"
            className="titlebar-win-btn"
            aria-label="Minimize window"
            onClick={() => void window.tubio.windowMinimize()}
          >
            <Minus size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="titlebar-win-btn"
            aria-label={platformInfo.isMaximized ? 'Restore window' : 'Maximize window'}
            onClick={() => void window.tubio.windowToggleMaximize()}
          >
            {platformInfo.isMaximized ? (
              <Copy size={12} strokeWidth={2} />
            ) : (
              <Square size={12} strokeWidth={2} />
            )}
          </button>
          <button
            type="button"
            className="titlebar-win-btn titlebar-win-btn--close"
            aria-label="Close window"
            onClick={() => void window.tubio.windowClose()}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}
    </header>
  )
}
