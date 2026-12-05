/** Given Chromium's output list, return the concrete default device id. */
export function resolveDefaultSinkId(
  outputs: Array<{ deviceId: string; label: string }>
): string {
  const def = outputs.find((d) => d.deviceId === 'default')
  if (!def) return ''
  const name = def.label.replace(/^Default\s*-\s*/i, '').trim()
  if (!name) return 'default'
  const concrete = outputs.find((d) => d.deviceId !== 'default' && d.label.trim() === name)
  // Fall back to the "default" alias when the concrete entry can't be matched.
  return concrete?.deviceId ?? 'default'
}

