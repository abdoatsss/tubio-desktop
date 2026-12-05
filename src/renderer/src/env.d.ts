/// <reference types="vite/client" />
import type { TubioBridge } from '@shared/types'

declare global {
  interface Window {
    tubio: TubioBridge
  }
}

export {}
