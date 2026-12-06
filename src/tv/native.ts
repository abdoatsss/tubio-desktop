/**
 * Typed access to the Android host's synchronous bridge (`window.TubioNative`, see NativeBridge.kt).
 * Every call returns JSON; failures come back as `{"__error": "..."}` and are rethrown here.
 */
interface TubioNativeApi {
  sqlExec(sql: string): string
  sqlRun(sql: string, paramsJson: string): string
  sqlAll(sql: string, paramsJson: string): string
  cipherAvailable(): boolean
  encrypt(plaintext: string): string
  decrypt(sealedB64: string): string
  sha256Hex(text: string): string
  exitApp(): void
  appVersion(): string
}

declare global {
  interface Window {
    TubioNative?: TubioNativeApi
  }
}

export function nativeApi(): TubioNativeApi {
  const api = window.TubioNative
  if (!api) throw new Error('Tubio TV native bridge is unavailable.')
  return api
}

export function callNative<T>(result: string): T {
  const parsed = JSON.parse(result) as unknown
  if (parsed && typeof parsed === 'object' && '__error' in parsed) {
    throw new Error(String((parsed as { __error: unknown }).__error))
  }
  return parsed as T
}
