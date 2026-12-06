import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, LoaderCircle, RefreshCw, X } from 'lucide-react'
import type { SignInState } from '@shared/types'
import { IS_TV } from '../utils/tvNavigation'
import './SignInDialog.css'

interface SignInDialogProps {
  open: boolean
  signInState: SignInState
  onCancel: () => void
  onRetry: () => void
}

export function SignInDialog({
  open,
  signInState,
  onCancel,
  onRetry
}: SignInDialogProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const pending = signInState.pending
  const isRequesting = signInState.phase === 'requesting_code'
  const isCompleting = signInState.phase === 'completing'
  const isError = signInState.phase === 'error'

  const handleCopyCode = async (): Promise<void> => {
    if (!pending) return
    await window.tubio.copyText(pending.userCode)
    setCopied(true)
  }

  const handleOpenBrowser = async (): Promise<void> => {
    if (!pending) return
    await window.tubio.copyText(pending.userCode)
    await window.tubio.openExternalUrl(pending.prefilledUrl)
  }

  return (
    <dialog
      ref={dialogRef}
      className="signin-dialog"
      aria-labelledby="signin-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      <div className="signin-card glass-surface">
        <div className="signin-header">
          <div>
            <p className="signin-eyebrow">Google Account</p>
            <h1 id="signin-dialog-title" className="signin-title">
              {IS_TV ? 'Sign in with your phone' : 'Finish signing in in your browser'}
            </h1>
          </div>
          <button
            type="button"
            className="signin-close-btn"
            aria-label="Cancel sign in"
            onClick={onCancel}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        {isRequesting && (
          <div className="signin-loading">
            <LoaderCircle size={26} className="signin-spin" />
            <p className="signin-subtitle">Preparing your Google sign-in session…</p>
          </div>
        )}

        {!isRequesting && pending && (
          <div className="signin-body">
            <div className="signin-main-col">
              <p className="signin-subtitle">
                {IS_TV ? (
                  <>
                    Scan the code with your phone, or go to{' '}
                    <strong>{pending.verificationUrl.replace(/^https?:\/\/(www\.)?/, '')}</strong> on any
                    device and enter this code.
                  </>
                ) : (
                  'We opened Google in your browser with your code prefilled and copied it to your clipboard as a fallback.'
                )}
              </p>

              <div className="signin-code-box" aria-label="Verification code">
                <span className="signin-code-label">Verification code</span>
                <span className="signin-code-value">{pending.userCode}</span>
              </div>

              {!IS_TV && (
              <div className="signin-actions">
                <button
                  type="button"
                  autoFocus
                  className="signin-pill signin-pill--white"
                  onClick={() => void handleOpenBrowser()}
                >
                  <ExternalLink size={15} strokeWidth={2} />
                  <span>Open browser again</span>
                </button>
                <button
                  type="button"
                  className="signin-pill signin-pill--glass"
                  onClick={() => void handleCopyCode()}
                >
                  {copied ? (
                    <>
                      <Check size={15} strokeWidth={2} />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} strokeWidth={2} />
                      <span>Copy code</span>
                    </>
                  )}
                </button>
              </div>
              )}
            </div>

            <div className="signin-qr-col">
              <div className="signin-qr-frame">
                <img
                  src={pending.qrDataUrl}
                  alt="QR code to sign in from your phone"
                  className="signin-qr-img"
                />
              </div>
              <span className="signin-qr-caption">{IS_TV ? 'Scan with your phone' : 'Or scan on your phone'}</span>
            </div>
          </div>
        )}

        {isError && (
          <div className="signin-error-box">
            <p className="signin-error-text">
              {signInState.errorMessage || 'Google sign-in did not complete.'}
            </p>
            <div className="signin-error-actions">
              <button
                type="button"
                className="signin-pill signin-pill--white"
                onClick={onRetry}
              >
                <RefreshCw size={15} strokeWidth={2} />
                <span>Try again</span>
              </button>
              <button
                type="button"
                className="signin-pill signin-pill--glass"
                onClick={onCancel}
              >
                <span>Cancel</span>
              </button>
            </div>
          </div>
        )}

        {!isRequesting && !isError && (
          <div className="signin-footer">
            <LoaderCircle size={15} className="signin-spin" />
            <span>
              {isCompleting
                ? 'Loading your YouTube profile…'
                : IS_TV
                  ? 'Waiting for you to confirm on your phone…'
                  : 'Waiting for browser confirmation…'}
            </span>
          </div>
        )}
      </div>
    </dialog>
  )
}
