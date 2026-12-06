/**
 * Electron APIs referenced by the shared main-process code, for the Android TV build.
 * A TV has no clipboard UI and usually no browser: sign-in uses the QR code and the code card instead.
 */
export const clipboard = {
  writeText(): void {}
}

export const shell = {
  async openExternal(): Promise<void> {}
}
