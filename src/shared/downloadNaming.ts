import type { DirectStreamOption, DownloadOption } from './types'

const INVALID_FILENAME_CHARS = /[<>:"/\\|?*]/g

export function sanitizeFilename(raw: string): string {
  const withoutControls = Array.from(raw)
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
  const cleaned = withoutControls
    .replace(INVALID_FILENAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
  return (cleaned || 'tubio-video').slice(0, 140)
}

export function formatDownloadFilename(
  pattern: string,
  meta: { title: string; channelName: string; qualityLabel: string },
  container: string
): string {
  const rendered = pattern
    .replaceAll('{title}', meta.title)
    .replaceAll('{channel}', meta.channelName)
    .replaceAll('{quality}', meta.qualityLabel)
  return `${sanitizeFilename(rendered)}.${container}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx += 1
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`
}

function detectCodecLabel(mimeType: string): string {
  if (mimeType.includes('av01')) return 'AV1'
  if (mimeType.includes('vp9') || mimeType.includes('vp09')) return 'VP9'
  if (mimeType.includes('avc1')) return 'H.264'
  if (mimeType.includes('opus')) return 'Opus'
  if (mimeType.includes('mp4a')) return 'AAC'
  return 'Media'
}

export function estimateBytesFromBitrate(bitrate: number, durationSeconds: number): number | null {
  if (bitrate <= 0 || durationSeconds <= 0) return null
  return Math.round((bitrate / 8) * durationSeconds)
}

/**
 * Builds deduplicated video quality options and audio-only options ordered best-first,
 * matching NewPipe's download picker clarity (resolution, codec, container, and size estimate).
 */
export function buildDownloadOptions(params: {
  videoStreams: DirectStreamOption[]
  audioStreams: DirectStreamOption[]
  durationSeconds: number
}): { videoOptions: DownloadOption[]; audioOptions: DownloadOption[] } {
  const bestAac = [...params.audioStreams]
    .filter((a) => a.mimeType.includes('mp4'))
    .sort((a, b) => b.bitrate - a.bitrate)[0]
  const bestOpus = [...params.audioStreams]
    .filter((a) => a.mimeType.includes('webm') || a.mimeType.includes('opus'))
    .sort((a, b) => b.bitrate - a.bitrate)[0]
  const bestAnyAudio = [...params.audioStreams].sort((a, b) => b.bitrate - a.bitrate)[0]

  const videoMap = new Map<string, DirectStreamOption>()
  for (const stream of params.videoStreams) {
    if (!stream.height) continue
    const isMp4 = stream.mimeType.includes('mp4')
    const codec = detectCodecLabel(stream.mimeType)
    const key = `${stream.height}-${codec}`
    const existing = videoMap.get(key)
    // Prefer H.264/MP4 for universal playback compatibility when heights tie, otherwise highest bitrate
    if (!existing || (isMp4 && !existing.mimeType.includes('mp4')) || stream.bitrate > existing.bitrate) {
      videoMap.set(key, stream)
    }
  }

  const sortedVideos = [...videoMap.values()].sort((a, b) => {
    const heightDiff = (b.height ?? 0) - (a.height ?? 0)
    if (heightDiff !== 0) return heightDiff
    const aH264 = a.mimeType.includes('avc1') ? 1 : 0
    const bH264 = b.mimeType.includes('avc1') ? 1 : 0
    return bH264 - aH264 || b.bitrate - a.bitrate
  })

  const videoOptions: DownloadOption[] = sortedVideos.map((v) => {
    const codec = detectCodecLabel(v.mimeType)
    const isWebm = v.mimeType.includes('webm')
    const pairedAudio = isWebm ? bestOpus ?? bestAnyAudio : bestAac ?? bestAnyAudio
    const container: 'mp4' | 'webm' = isWebm && pairedAudio?.mimeType.includes('webm') ? 'webm' : 'mp4'
    const vSize = v.contentLength ?? estimateBytesFromBitrate(v.bitrate, params.durationSeconds) ?? 0
    const aSize = pairedAudio
      ? pairedAudio.contentLength ?? estimateBytesFromBitrate(pairedAudio.bitrate, params.durationSeconds) ?? 0
      : 0
    const estimatedBytes = vSize + aSize > 0 ? vSize + aSize : null

    return {
      id: `v-${v.itag}`,
      kind: 'video',
      label: `${v.qualityLabel || `${v.height}p`} · ${codec}`,
      container,
      videoItag: v.itag,
      audioItag: pairedAudio?.itag ?? null,
      height: v.height,
      codecLabel: codec,
      estimatedBytes
    }
  })

  const audioOptions: DownloadOption[] = []
  if (bestAac) {
    audioOptions.push({
      id: `a-${bestAac.itag}`,
      kind: 'audio',
      label: `Audio · AAC (${Math.round(bestAac.bitrate / 1000)} kbps)`,
      container: 'm4a',
      videoItag: null,
      audioItag: bestAac.itag,
      height: null,
      codecLabel: 'AAC',
      estimatedBytes:
        bestAac.contentLength ?? estimateBytesFromBitrate(bestAac.bitrate, params.durationSeconds)
    })
  }
  if (bestOpus) {
    audioOptions.push({
      id: `a-${bestOpus.itag}`,
      kind: 'audio',
      label: `Audio · Opus (${Math.round(bestOpus.bitrate / 1000)} kbps)`,
      container: 'opus',
      videoItag: null,
      audioItag: bestOpus.itag,
      height: null,
      codecLabel: 'Opus',
      estimatedBytes:
        bestOpus.contentLength ?? estimateBytesFromBitrate(bestOpus.bitrate, params.durationSeconds)
    })
  }

  return { videoOptions, audioOptions }
}

/**
 * The download dialog shows a short, calm list: one row per resolution (the most compatible
 * codec for that height, preferring H.264/MP4) plus a single "Audio only" row.
 * Codec, container and audio pairing are decided for the user.
 */
export function pickSimpleDownloadChoices(
  videoOptions: DownloadOption[],
  audioOptions: DownloadOption[],
  maxRows = 5
): DownloadOption[] {
  const codecRank = (o: DownloadOption): number =>
    o.codecLabel === 'H.264' ? 0 : o.codecLabel === 'VP9' ? 1 : 2
  const byHeight = new Map<number, DownloadOption>()
  for (const o of videoOptions) {
    if (!o.height) continue
    const prev = byHeight.get(o.height)
    if (!prev || codecRank(o) < codecRank(prev)) byHeight.set(o.height, o)
  }
  const videos = [...byHeight.values()]
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    .slice(0, maxRows)
    .map((o) => ({ ...o, label: simpleQualityLabel(o.height ?? 0) }))
  const audio =
    audioOptions.find((o) => o.container === 'm4a') ?? audioOptions[0] ?? null
  return audio ? [...videos, { ...audio, label: 'Audio only' }] : videos
}

export function simpleQualityLabel(height: number): string {
  if (height >= 2160) return '4K'
  if (height >= 1440) return '1440p'
  return `${height}p`
}

/** Quality presets the user can remember: 'best', a height like '1080p', or 'audio'. */
export const DOWNLOAD_QUALITY_PRESETS = ['best', '2160p', '1440p', '1080p', '720p', '480p', 'audio'] as const

export function presetForChoice(choice: DownloadOption): string {
  return choice.kind === 'audio' ? 'audio' : `${choice.height ?? 1080}p`
}

/**
 * Picks the row matching a remembered preset: 'audio' → the audio row, 'best' → the top row,
 * '1080p' → the highest resolution not above 1080p (or the lowest available if all are higher).
 */
export function chooseByPreset(choices: DownloadOption[], preset: string): DownloadOption | null {
  const videos = choices.filter((c) => c.kind === 'video')
  if (preset === 'audio') return choices.find((c) => c.kind === 'audio') ?? videos[0] ?? null
  if (preset === 'best') return videos[0] ?? choices[0] ?? null
  const wanted = Number.parseInt(preset, 10) || 1080
  return (
    videos.find((c) => (c.height ?? 0) <= wanted) ?? videos[videos.length - 1] ?? choices[0] ?? null
  )
}
