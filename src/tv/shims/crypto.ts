import { nativeApi } from '../native'

/** node:crypto, as far as the shared main-process code uses it. */
export function createHash(algorithm: string): {
  update: (data: string) => { digest: (encoding: 'hex') => string }
} {
  if (algorithm !== 'sha256') throw new Error(`Unsupported hash: ${algorithm}`)
  return {
    update: (data: string) => ({
      digest: () => nativeApi().sha256Hex(data)
    })
  }
}

export function randomUUID(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export default { createHash, randomUUID }
