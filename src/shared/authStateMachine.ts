import type { Profile, SignInErrorCode, SignInPendingPayload, SignInState } from './types'

export type SignInEvent =
  | { type: 'RESET' }
  | { type: 'REQUEST_STARTED' }
  | { type: 'CODE_RECEIVED'; payload: SignInPendingPayload }
  | { type: 'COMPLETING' }
  | { type: 'AUTHENTICATED'; profile: Profile }
  | { type: 'FAILED'; code: SignInErrorCode; message: string }
  | { type: 'CANCELLED' }

export function createInitialSignInState(): SignInState {
  return {
    phase: 'idle',
    pending: null,
    profile: null,
    errorMessage: null,
    errorCode: null
  }
}

export function reduceSignInState(state: SignInState, event: SignInEvent): SignInState {
  switch (event.type) {
    case 'RESET':
      return createInitialSignInState()

    case 'REQUEST_STARTED':
      return {
        phase: 'requesting_code',
        pending: null,
        profile: null,
        errorMessage: null,
        errorCode: null
      }

    case 'CODE_RECEIVED':
      return {
        phase: 'awaiting_user',
        pending: event.payload,
        profile: null,
        errorMessage: null,
        errorCode: null
      }

    case 'COMPLETING':
      if (state.phase === 'idle' || state.phase === 'authenticated') {
        return state
      }
      return {
        ...state,
        phase: 'completing',
        errorMessage: null,
        errorCode: null
      }

    case 'AUTHENTICATED':
      return {
        phase: 'authenticated',
        pending: null,
        profile: event.profile,
        errorMessage: null,
        errorCode: null
      }

    case 'FAILED':
      return {
        phase: 'error',
        pending: state.pending,
        profile: null,
        errorMessage: event.message,
        errorCode: event.code
      }

    case 'CANCELLED':
      return createInitialSignInState()
  }
}

export function buildPrefilledVerificationUrl(verificationUrl: string, userCode: string): string {
  try {
    const parsed = new URL(verificationUrl)
    parsed.searchParams.set('user_code', userCode)
    return parsed.toString()
  } catch {
    return `https://www.google.com/device?user_code=${encodeURIComponent(userCode)}`
  }
}

export function mapOAuthErrorCode(rawError: string | undefined): SignInErrorCode {
  switch (rawError) {
    case 'access_denied':
      return 'access_denied'
    case 'expired_token':
      return 'expired_token'
    default:
      return 'unknown'
  }
}
