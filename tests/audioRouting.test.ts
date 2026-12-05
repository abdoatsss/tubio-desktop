import { describe, expect, it } from 'vitest'
import { resolveDefaultSinkId } from '@shared/audioSink'

describe('resolveDefaultSinkId', () => {
  const outputs = [
    { deviceId: 'default', label: 'Default - Buds4 Pro (Bluetooth)' },
    { deviceId: 'bh', label: 'BlackHole 2ch (Virtual)' },
    { deviceId: 'spk', label: 'MacBook Air Speakers (Built-in)' },
    { deviceId: 'buds', label: 'Buds4 Pro (Bluetooth)' }
  ]

  it('returns the concrete device behind the system default', () => {
    expect(resolveDefaultSinkId(outputs)).toBe('buds')
  })

  it('follows a changed default', () => {
    const switched = [{ deviceId: 'default', label: 'Default - MacBook Air Speakers (Built-in)' }, ...outputs.slice(1)]
    expect(resolveDefaultSinkId(switched)).toBe('spk')
  })

  it('falls back to the default alias when the device cannot be matched', () => {
    expect(resolveDefaultSinkId([{ deviceId: 'default', label: 'Default - Something' }])).toBe('default')
    expect(resolveDefaultSinkId([])).toBe('')
  })

  it('does not match an unlabeled device when labels are hidden', () => {
    const hidden = [
      { deviceId: 'default', label: '' },
      { deviceId: 'bh', label: '' },
      { deviceId: 'buds', label: '' }
    ]
    expect(resolveDefaultSinkId(hidden)).toBe('default')
  })
})
