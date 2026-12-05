import { describe, expect, it } from 'vitest'
import {
  buildDownloadAudioTracks,
  buildPlayerAudioTrackOptions,
  formatAudioTrackLabel,
  type ShakaAudioTrackLike
} from '@shared/audioTracks'
import type { DirectStreamOption } from '@shared/types'

function makeShakaTrack(overrides: Partial<ShakaAudioTrackLike>): ShakaAudioTrackLike {
  return {
    active: false,
    language: 'en-US',
    label: null,
    codecs: 'opus',
    primary: false,
    roles: [],
    channelsCount: 2,
    audioSamplingRate: 48000,
    ...overrides
  }
}

function makeDirectAudio(overrides: Partial<DirectStreamOption>): DirectStreamOption {
  return {
    itag: 140,
    url: 'https://example.test/a',
    mimeType: 'audio/mp4; codecs="mp4a.40.2"',
    qualityLabel: 'Audio',
    height: null,
    fps: null,
    hasVideo: false,
    hasAudio: true,
    bitrate: 128000,
    contentLength: 1_000_000,
    ...overrides
  }
}

describe('audioTracks helpers', () => {
  it('places the original audio track at the top and sorts other tracks alphabetically', () => {
    const tracks: ShakaAudioTrackLike[] = [
      makeShakaTrack({ language: 'es', label: 'Spanish', roles: ['alternate', 'dub'], codecs: 'mp4a.40.2', audioSamplingRate: 44100 }),
      makeShakaTrack({ language: 'es', label: 'Spanish', roles: ['alternate', 'dub'], codecs: 'opus', audioSamplingRate: 48000 }),
      makeShakaTrack({ language: 'ar', label: 'Arabic', roles: ['alternate', 'dub'], codecs: 'mp4a.40.2', audioSamplingRate: 44100, active: false }),
      makeShakaTrack({ language: 'ar', label: 'Arabic', roles: ['alternate', 'dub'], codecs: 'opus', audioSamplingRate: 48000 }),
      makeShakaTrack({ language: 'en-US', label: 'English (US) original', roles: ['main'], primary: true, codecs: 'mp4a.40.2', audioSamplingRate: 44100, active: true }),
      makeShakaTrack({ language: 'en-US', label: 'English (US) original', roles: ['main'], primary: true, codecs: 'opus', audioSamplingRate: 48000 })
    ]

    const options = buildPlayerAudioTrackOptions(tracks)
    expect(options.map((o) => [o.label, o.isOriginal, o.active])).toEqual([
      ['English (US)', true, true],
      ['Arabic', false, false],
      ['Spanish', false, false]
    ])
    // Picks opus codec variant when deduplicating so switches stay on 48 kHz Opus
    expect(options[0]?.track.codecs).toBe('opus')
    expect(options[2]?.track.codecs).toBe('opus')
  })

  it('labels a single track with no metadata as Original', () => {
    const options = buildPlayerAudioTrackOptions([
      makeShakaTrack({ language: 'und', label: null, active: true, primary: false, roles: [] })
    ])
    expect(options).toHaveLength(1)
    expect(options[0]?.isOriginal).toBe(true)
    expect(options[0]?.label).toBe('Original')
  })

  it('formats track labels cleanly without duplicating original suffix', () => {
    expect(formatAudioTrackLabel('English (US) original', 'en-US', true)).toBe('English (US)')
    expect(formatAudioTrackLabel(null, 'fr', false)).toBe('French')
    expect(formatAudioTrackLabel(null, 'und', true)).toBe('Original')
  })

  it('builds deduplicated download audio tracks with original first', () => {
    const streams: DirectStreamOption[] = [
      makeDirectAudio({
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        audioTrackId: 'es.3',
        audioTrackLabel: 'Spanish',
        audioLanguageCode: 'es',
        isOriginalAudio: false
      }),
      makeDirectAudio({
        itag: 251,
        mimeType: 'audio/webm; codecs="opus"',
        audioTrackId: 'es.3',
        audioTrackLabel: 'Spanish',
        audioLanguageCode: 'es',
        isOriginalAudio: false
      }),
      makeDirectAudio({
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        audioTrackId: 'ar.3',
        audioTrackLabel: 'Arabic',
        audioLanguageCode: 'ar',
        isOriginalAudio: false
      }),
      makeDirectAudio({
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        audioTrackId: 'en-US.4',
        audioTrackLabel: 'English (US) original',
        audioLanguageCode: 'en-US',
        isOriginalAudio: true
      }),
      makeDirectAudio({
        itag: 251,
        mimeType: 'audio/webm; codecs="opus"',
        audioTrackId: 'en-US.4',
        audioTrackLabel: 'English (US) original',
        audioLanguageCode: 'en-US',
        isOriginalAudio: true
      })
    ]

    const tracks = buildDownloadAudioTracks(streams, 200)
    expect(tracks.map((t) => [t.id, t.label, t.isOriginal, t.aacItag, t.opusItag])).toEqual([
      ['en-US.4', 'English (US)', true, 140, 251],
      ['ar.3', 'Arabic', false, 140, null],
      ['es.3', 'Spanish', false, 140, 251]
    ])
  })
})
