import { safeStorage } from 'electron'

export interface TokenCipher {
  isAvailable: () => boolean
  encrypt: (plaintext: string) => Buffer
  decrypt: (ciphertext: Buffer) => string
}

/**
 * Encrypts and decrypts OAuth credentials exclusively through Electron safeStorage
 * (macOS Keychain / Windows DPAPI / Linux Secret Service). Never falls back to plaintext.
 */
export function createElectronTokenCipher(): TokenCipher {
  return {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plaintext: string) => {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('OS secure storage is unavailable; refusing to store tokens in plain text.')
      }
      return safeStorage.encryptString(plaintext)
    },
    decrypt: (ciphertext: Buffer) => {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('OS secure storage is unavailable; cannot decrypt stored tokens.')
      }
      return safeStorage.decryptString(ciphertext)
    }
  }
}
