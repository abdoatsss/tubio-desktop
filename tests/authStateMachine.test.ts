import { describe, expect, it } from 'vitest'
import {
  buildPrefilledVerificationUrl,
  createInitialSignInState,
  mapOAuthErrorCode,
  reduceSignInState
} from '@shared/authStateMachine'
import type { Profile, SignInPendingPayload } from '@shared/types'

const samplePending: SignInPendingPayload = {
  userCode: 'ABCD-EFGH-IJKL',
  verificationUrl: 'https://www.google.com/device',
  prefilledUrl: 'https://www.google.com/device?user_code=ABCD-EFGH-IJKL',
  qrDataUrl: 'data:image/png;base64,AAA',
  expiresAt: 2_000_000_000_000,
  intervalSeconds: 5
}

const sampleProfile: Profile = {
  id: 'google_1234',
  kind: 'google',
  name: 'Alex Rivera',
  handle: '@alexrivera',
  avatarUrl: 'https://yt3.ggpht.com/avatar.jpg',
  avatarColor: '#C7D7F5',
  createdAt: 1000,
  lastUsedAt: 1000
}

describe('authStateMachine', () => {
  it('transitions cleanly through device-flow sign-in', () => {
    let state = createInitialSignInState()
    expect(state.phase).toBe('idle')

    state = reduceSignInState(state, { type: 'REQUEST_STARTED' })
    expect(state.phase).toBe('requesting_code')

    state = reduceSignInState(state, { type: 'CODE_RECEIVED', payload: samplePending })
    expect(state.phase).toBe('awaiting_user')
    expect(state.pending?.userCode).toBe('ABCD-EFGH-IJKL')

    state = reduceSignInState(state, { type: 'COMPLETING' })
    expect(state.phase).toBe('completing')
    expect(state.pending?.userCode).toBe('ABCD-EFGH-IJKL')

    state = reduceSignInState(state, { type: 'AUTHENTICATED', profile: sampleProfile })
    expect(state.phase).toBe('authenticated')
    expect(state.profile?.id).toBe('google_1234')
    expect(state.pending).toBeNull()
  })

  it('preserves pending metadata on error and resets on cancel', () => {
    let state = reduceSignInState(createInitialSignInState(), {
      type: 'CODE_RECEIVED',
      payload: samplePending
    })
    state = reduceSignInState(state, {
      type: 'FAILED',
      code: 'expired_token',
      message: 'Code expired'
    })
    expect(state.phase).toBe('error')
    expect(state.errorCode).toBe('expired_token')
    expect(state.pending?.userCode).toBe('ABCD-EFGH-IJKL')

    const cancelled = reduceSignInState(state, { type: 'CANCELLED' })
    expect(cancelled).toEqual(createInitialSignInState())
  })

  it('ignores COMPLETING when idle or already authenticated', () => {
    const idle = createInitialSignInState()
    expect(reduceSignInState(idle, { type: 'COMPLETING' })).toBe(idle)

    const authed = reduceSignInState(idle, { type: 'AUTHENTICATED', profile: sampleProfile })
    expect(reduceSignInState(authed, { type: 'COMPLETING' })).toBe(authed)
  })

  it('builds prefilled Google device verification URLs', () => {
    expect(buildPrefilledVerificationUrl('https://www.google.com/device', 'TXK-FMZ-JJYD')).toBe(
      'https://www.google.com/device?user_code=TXK-FMZ-JJYD'
    )
    expect(buildPrefilledVerificationUrl('not a url', 'ABC-123')).toBe(
      'https://www.google.com/device?user_code=ABC-123'
    )
  })

  it('maps OAuth error strings cleanly', () => {
    expect(mapOAuthErrorCode('access_denied')).toBe('access_denied')
    expect(mapOAuthErrorCode('expired_token')).toBe('expired_token')
    expect(mapOAuthErrorCode('something_else')).toBe('unknown')
    expect(mapOAuthErrorCode(undefined)).toBe('unknown')
  })
})
