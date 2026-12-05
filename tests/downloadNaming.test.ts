import { describe, expect, it } from 'vitest'
import {
  buildDownloadOptions,
  chooseByPreset,
  presetForChoice,
  formatBytes,
  formatDownloadFilename,
  pickSimpleDownloadChoices,
  sanitizeFilename
} from '@shared/downloadNaming'
import type { DownloadOption } from '@shared/types'

describe('downloadNaming & format selection', () => {
  it('sanitizes invalid filename characters cleanly', () => {
    expect(sanitizeFilename('Live: Berlin / 2026? *HD*')).toBe('Live Berlin 2026 HD')
    expect(sanitizeFilename('   ...   ')).toBe('tubio-video')
    expect(
      formatDownloadFilename(
        '{title} - {channel} [{quality}]',
        { title: 'A/B: Test', channelName: 'Channel', qualityLabel: '1080p' },
        'mp4'
      )
    ).toBe('A B Test - Channel [1080p].mp4')
  })

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(52 * 1024 * 1024)).toBe('52.0 MB')
    expect(formatBytes(2.4 * 1024 * 1024 * 1024)).toBe('2.4 GB')
  })

  it('builds deduplicated video and audio options ordered best-first', () => {
    const { videoOptions, audioOptions } = buildDownloadOptions({
      durationSeconds: 200,
      videoStreams: [
        {
          itag: 136,
          url: 'https://v/720',
          mimeType: 'video/mp4; codecs="avc1.4d401f"',
          qualityLabel: '720p',
          height: 720,
          fps: 30,
          hasVideo: true,
          hasAudio: false,
          bitrate: 2_000_000,
          contentLength: 40_000_000
        },
        {
          itag: 137,
          url: 'https://v/1080',
          mimeType: 'video/mp4; codecs="avc1.640028"',
          qualityLabel: '1080p',
          height: 1080,
          fps: 30,
          hasVideo: true,
          hasAudio: false,
          bitrate: 4_000_000,
          contentLength: 80_000_000
        },
        {
          itag: 248,
          url: 'https://v/1080-vp9',
          mimeType: 'video/webm; codecs="vp9"',
          qualityLabel: '1080p',
          height: 1080,
          fps: 30,
          hasVideo: true,
          hasAudio: false,
          bitrate: 3_500_000,
          contentLength: 70_000_000
        }
      ],
      audioStreams: [
        {
          itag: 140,
          url: 'https://a/140',
          mimeType: 'audio/mp4; codecs="mp4a.40.2"',
          qualityLabel: 'Audio',
          height: null,
          fps: null,
          hasVideo: false,
          hasAudio: true,
          bitrate: 128_000,
          contentLength: 3_200_000
        },
        {
          itag: 251,
          url: 'https://a/251',
          mimeType: 'audio/webm; codecs="opus"',
          qualityLabel: 'Audio',
          height: null,
          fps: null,
          hasVideo: false,
          hasAudio: true,
          bitrate: 160_000,
          contentLength: 4_000_000
        }
      ]
    })

    expect(videoOptions.map((o) => `${o.height}-${o.codecLabel}`)).toEqual([
      '1080-H.264',
      '1080-VP9',
      '720-H.264'
    ])
    expect(videoOptions[0]?.container).toBe('mp4')
    expect(videoOptions[0]?.estimatedBytes).toBe(83_200_000)
    expect(videoOptions[1]?.container).toBe('webm')
    expect(audioOptions.map((a) => a.container)).toEqual(['m4a', 'opus'])
  })
})

describe('pickSimpleDownloadChoices', () => {
  const opt = (id: string, height: number | null, codecLabel: string, container: DownloadOption['container']): DownloadOption => ({
    id, kind: height ? 'video' : 'audio', label: id, container, videoItag: 1, audioItag: 2, height, codecLabel, estimatedBytes: 10
  })

  it('keeps one row per resolution, prefers H.264, adds a single audio row', () => {
    const choices = pickSimpleDownloadChoices(
      [opt('v1', 2160, 'VP9', 'webm'), opt('v2', 1080, 'AV1', 'mp4'), opt('v3', 1080, 'H.264', 'mp4'), opt('v4', 1080, 'VP9', 'webm'), opt('v5', 720, 'H.264', 'mp4')],
      [opt('a1', null, 'Opus', 'opus'), opt('a2', null, 'AAC', 'm4a')]
    )
    expect(choices.map((c) => [c.id, c.label])).toEqual([
      ['v1', '4K'], ['v3', '1080p'], ['v5', '720p'], ['a2', 'Audio only']
    ])
  })

  it('caps the number of video rows', () => {
    const many = [2160, 1440, 1080, 720, 480, 360, 240, 144].map((h) => opt(`v${h}`, h, 'H.264', 'mp4'))
    expect(pickSimpleDownloadChoices(many, [], 4)).toHaveLength(4)
  })
})

describe('chooseByPreset', () => {
  const v = (h: number): DownloadOption => ({
    id: `v${h}`, kind: 'video', label: `${h}p`, container: 'mp4', videoItag: 1, audioItag: 2, height: h, codecLabel: 'H.264', estimatedBytes: 1
  })
  const a: DownloadOption = { id: 'a', kind: 'audio', label: 'Audio only', container: 'm4a', videoItag: null, audioItag: 2, height: null, codecLabel: 'AAC', estimatedBytes: 1 }
  const choices = [v(2160), v(1080), v(720), a]

  it('applies a remembered preset', () => {
    expect(chooseByPreset(choices, 'best')?.id).toBe('v2160')
    expect(chooseByPreset(choices, '1440p')?.id).toBe('v1080')
    expect(chooseByPreset(choices, '720p')?.id).toBe('v720')
    expect(chooseByPreset(choices, '360p')?.id).toBe('v720')
    expect(chooseByPreset(choices, 'audio')?.id).toBe('a')
  })

  it('maps a choice back to its preset', () => {
    expect(presetForChoice(v(1080))).toBe('1080p')
    expect(presetForChoice(a)).toBe('audio')
  })
})
