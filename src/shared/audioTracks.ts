import { estimateBytesFromBitrate } from './downloadNaming'
import type { DirectStreamOption, DownloadAudioTrack } from './types'

export interface ShakaAudioTrackLike {
  active: boolean
  language: string
  label: string | null
  codecs: string | null
  primary: boolean
  roles: string[]
  channelsCount?: number | null
  audioSamplingRate?: number | null
}

export interface PlayerAudioTrackOption<T extends ShakaAudioTrackLike = ShakaAudioTrackLike> {
  key: string
  label: string
  isOriginal: boolean
  active: boolean
  track: T
}

const languageDisplayNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'language' })
    : null

function resolveLanguageName(code: string | null | undefined): string | null {
  const trimmed = code?.trim()
  if (!trimmed || trimmed === 'und' || trimmed === 'zxx') return null
  try {
    return languageDisplayNames?.of(trimmed) ?? trimmed
  } catch {
    return trimmed
  }
}

export function formatAudioTrackLabel(
  label: string | null | undefined,
  language: string | null | undefined,
  isOriginal: boolean
): string {
  const cleaned = (label ?? '')
    .replace(/\s*\(?\boriginal\b\)?\s*$/i, '')
    .trim()
  if (cleaned) return cleaned
  const langName = resolveLanguageName(language)
  if (langName) return langName
  return isOriginal ? 'Original' : 'Audio'
}

function isOriginalShakaTrack(track: ShakaAudioTrackLike): boolean {
  if (track.roles.includes('main') || track.primary) return true
  if (track.roles.includes('dub')) return false
  return /\boriginal\b/i.test(track.label ?? '')
}

function scoreShakaTrack(track: ShakaAudioTrackLike): number {
  const isOpus = track.codecs?.toLowerCase().includes('opus') ? 1 : 0
  const rate = track.audioSamplingRate ?? 0
  const channels = track.channelsCount ?? 0
  return isOpus * 1_000_000 + rate * 10 + channels
}

export function buildPlayerAudioTrackOptions<T extends ShakaAudioTrackLike>(
  tracks: T[]
): PlayerAudioTrackOption<T>[] {
  const groups = new Map<
    string,
    {
      key: string
      label: string
      isOriginal: boolean
      active: boolean
      variants: T[]
    }
  >()

  for (const track of tracks) {
    const isOrig = isOriginalShakaTrack(track)
    const isDub = track.roles.includes('dub') && !isOrig
    const lang = (track.language || 'und').toLowerCase()
    const baseLabel = formatAudioTrackLabel(track.label, track.language, isOrig)
    const roleTag = isOrig ? 'main' : isDub ? 'dub' : 'other'
    const key = `${lang}|${baseLabel.toLowerCase()}|${roleTag}`

    const existing = groups.get(key)
    if (existing) {
      existing.active = existing.active || track.active
      existing.isOriginal = existing.isOriginal || isOrig
      existing.variants.push(track)
    } else {
      groups.set(key, {
        key,
        label: baseLabel,
        isOriginal: isOrig,
        active: track.active,
        variants: [track]
      })
    }
  }

  const groupList = Array.from(groups.values())
  const onlyOneGroup = groupList.length === 1

  const options: PlayerAudioTrackOption<T>[] = groupList.map((group) => {
    const bestTrack = [...group.variants].sort(
      (a, b) => scoreShakaTrack(b) - scoreShakaTrack(a)
    )[0]!
    const isOriginal = onlyOneGroup ? true : group.isOriginal
    return {
      key: group.key,
      label: onlyOneGroup && group.label === 'Audio' ? 'Original' : group.label,
      isOriginal,
      active: group.active,
      track: bestTrack
    }
  })

  return options.sort((a, b) => {
    if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1
    return a.label.localeCompare(b.label)
  })
}

export function buildDownloadAudioTracks(
  audioStreams: DirectStreamOption[],
  durationSeconds: number
): DownloadAudioTrack[] {
  const groups = new Map<
    string,
    {
      id: string
      label: string
      languageCode: string | null
      isOriginal: boolean
      streams: DirectStreamOption[]
    }
  >()

  for (const stream of audioStreams) {
    const isOriginal = Boolean(stream.isOriginalAudio)
    const lang = stream.audioLanguageCode ?? null
    const id =
      stream.audioTrackId ??
      `${lang ?? 'und'}|${isOriginal ? 'original' : 'alt'}`
    const label = formatAudioTrackLabel(stream.audioTrackLabel, lang, isOriginal)

    const existing = groups.get(id)
    if (existing) {
      existing.isOriginal = existing.isOriginal || isOriginal
      existing.streams.push(stream)
    } else {
      groups.set(id, {
        id,
        label,
        languageCode: lang,
        isOriginal,
        streams: [stream]
      })
    }
  }

  const groupList = Array.from(groups.values())
  const hasExplicitOriginal = groupList.some((g) => g.isOriginal)

  const tracks: DownloadAudioTrack[] = groupList.map((group) => {
    const isOriginal =
      groupList.length === 1 || !hasExplicitOriginal ? true : group.isOriginal
    const bestAac = [...group.streams]
      .filter((s) => s.mimeType.includes('mp4'))
      .sort((a, b) => b.bitrate - a.bitrate)[0]
    const bestOpus = [...group.streams]
      .filter((s) => s.mimeType.includes('webm') || s.mimeType.includes('opus'))
      .sort((a, b) => b.bitrate - a.bitrate)[0]

    return {
      id: group.id,
      label: group.label,
      languageCode: group.languageCode,
      isOriginal,
      aacItag: bestAac?.itag ?? null,
      opusItag: bestOpus?.itag ?? null,
      aacEstimatedBytes: bestAac
        ? bestAac.contentLength ?? estimateBytesFromBitrate(bestAac.bitrate, durationSeconds)
        : null,
      opusEstimatedBytes: bestOpus
        ? bestOpus.contentLength ?? estimateBytesFromBitrate(bestOpus.bitrate, durationSeconds)
        : null
    }
  })

  return tracks.sort((a, b) => {
    if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1
    return a.label.localeCompare(b.label)
  })
}
