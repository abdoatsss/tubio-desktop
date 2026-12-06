import { randomUUID } from 'crypto'
import { spawn } from 'child_process'
import { mkdir, open, rm, stat, statfs } from 'fs/promises'
import { basename, join } from 'path'
import { Notification } from 'electron'
import ffmpegPath from 'ffmpeg-static'
import { Constants, type Innertube } from 'youtubei.js'
import { buildDownloadAudioTracks } from '@shared/audioTracks'
import {
  buildDownloadOptions,
  formatDownloadFilename
} from '@shared/downloadNaming'
import { pickBestThumbnailUrl } from '@shared/feedMapper'
import type {
  DirectStreamOption,
  DownloadInspection,
  DownloadJob,
  PlayerSubtitleTrack,
  StartDownloadRequest
} from '@shared/types'
import type { TubioDatabase } from '../storage/database'
import { extractDecipheredDirectStreams } from '../youtube/playerLoader'
import { downloadStreamChunked, HttpStatusError } from './streamDownloader'

const DOWNLOAD_CLIENTS = ['VISIONOS', 'IOS'] as const
type DownloadClient = (typeof DOWNLOAD_CLIENTS)[number]

interface ResolvedDownloadSource {
  client: DownloadClient
  userAgent: string
  info: Awaited<ReturnType<Innertube['getBasicInfo']>>
  directVideoStreams: DirectStreamOption[]
  directAudioStreams: DirectStreamOption[]
}

interface ActiveTask {
  abort: AbortController
  paused: boolean
  cancelled: boolean
}

export class DownloadManager {
  private readonly db: TubioDatabase
  private readonly getClient: (profileId: string) => Promise<Innertube>
  private readonly onJobsChanged: (jobs: DownloadJob[]) => void
  private readonly activeTasks = new Map<string, ActiveTask>()
  private readonly liveSpeeds = new Map<string, number>()

  /** Private offline library inside the app's data folder; used unless the user picked a folder. */
  private readonly libraryDir: string

  constructor(options: {
    db: TubioDatabase
    libraryDir: string
    getClient: (profileId: string) => Promise<Innertube>
    onJobsChanged: (jobs: DownloadJob[]) => void
  }) {
    this.db = options.db
    this.libraryDir = options.libraryDir
    this.getClient = options.getClient
    this.onJobsChanged = options.onJobsChanged
  }

  initializeAfterRestart(): void {
    const all = this.db.listDownloads()
    for (const job of all) {
      if (job.status === 'downloading' || job.status === 'muxing') {
        this.db.updateDownload(job.id, {
          status: 'paused',
          stageText: 'Paused after restart — click Resume',
          errorMessage: null
        })
      }
    }
    this.pumpQueue()
  }

  listJobs(profileId: string): DownloadJob[] {
    return this.db.listDownloads(profileId).map((j) => ({
      ...j,
      speedBytesPerSec: this.liveSpeeds.get(j.id) ?? 0
    }))
  }

  private emitChange(profileId: string): void {
    this.onJobsChanged(this.listJobs(profileId))
  }

  private async resolveDownloadSource(
    innertube: Innertube,
    videoId: string,
    clients: readonly DownloadClient[] = DOWNLOAD_CLIENTS
  ): Promise<ResolvedDownloadSource> {
    let lastError: unknown = null

    for (const client of clients) {
      try {
        const info = await innertube.getBasicInfo(videoId, { client })
        const status = info.playability_status?.status
        if (status && status !== 'OK') {
          lastError = new Error(info.playability_status?.reason || `Video unavailable (${status})`)
          continue
        }
        const { directVideoStreams, directAudioStreams } = await extractDecipheredDirectStreams(
          info.streaming_data?.adaptive_formats ?? [],
          innertube.session.player,
          { includeAllAudioTracks: true }
        )
        if (directVideoStreams.length === 0 && directAudioStreams.length === 0) {
          lastError = new Error('No direct streams available for download.')
          continue
        }
        return {
          client,
          userAgent: Constants.CLIENTS[client].USER_AGENT,
          info,
          directVideoStreams,
          directAudioStreams
        }
      } catch (error) {
        lastError = error
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Unable to fetch video streams.')
  }

  async inspectVideo(profileId: string, videoId: string): Promise<DownloadInspection> {
    const innertube = await this.getClient(profileId)
    const source = await this.resolveDownloadSource(innertube, videoId)
    const { info, directVideoStreams, directAudioStreams } = source

    const durationSeconds = info.basic_info.duration ?? 0
    const audioTracks = buildDownloadAudioTracks(directAudioStreams, durationSeconds)
    const defaultTrackId = audioTracks[0]?.id ?? null
    const defaultAudioStreams = defaultTrackId
      ? directAudioStreams.filter(
          (s) => (s.audioTrackId ?? s.audioLanguageCode ?? null) === defaultTrackId || s.isOriginalAudio
        )
      : directAudioStreams
    const { videoOptions, audioOptions } = buildDownloadOptions({
      videoStreams: directVideoStreams,
      audioStreams: defaultAudioStreams.length > 0 ? defaultAudioStreams : directAudioStreams,
      durationSeconds
    })

    let captionTracks = info.captions?.caption_tracks ?? []
    if (captionTracks.length === 0) {
      const webInfo = await innertube.getBasicInfo(videoId).catch(() => null)
      captionTracks = webInfo?.captions?.caption_tracks ?? []
    }
    const subtitles: PlayerSubtitleTrack[] = captionTracks
      .filter((t) => Boolean(t.base_url))
      .map((t) => ({
        label: t.name?.text ?? t.language_code ?? 'Subtitles',
        languageCode: t.language_code ?? 'und',
        url: t.base_url.includes('fmt=') ? t.base_url : `${t.base_url}&fmt=vtt`,
        isAutoGenerated: t.kind === 'asr'
      }))

    const settings = this.db.getSettings()
    return {
      videoId,
      title: info.basic_info.title ?? 'Untitled Video',
      channelName: info.basic_info.author ?? 'YouTube',
      durationSeconds,
      thumbnailUrl:
        pickBestThumbnailUrl(info.basic_info.thumbnail) ??
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      videoOptions,
      audioOptions,
      audioTracks,
      subtitles,
      defaultFolder: settings.downloadFolder
    }
  }

  async startDownload(request: StartDownloadRequest): Promise<DownloadJob> {
    const innertube = await this.getClient(request.profileId)
    const { info, directVideoStreams, directAudioStreams } = await this.resolveDownloadSource(
      innertube,
      request.videoId
    )

    const videoStream = request.videoItag
      ? directVideoStreams.find((s) => s.itag === request.videoItag)
      : undefined
    const audioStream = findSelectedAudioStream(
      directAudioStreams,
      request.audioItag,
      request.audioTrackId
    )

    const estimatedTotal =
      (videoStream?.contentLength ?? 0) + (audioStream?.contentLength ?? 0)

    const destinationFolder = request.destinationFolder.trim() || this.libraryDir
    await mkdir(destinationFolder, { recursive: true })
    if (estimatedTotal > 0) {
      const disk = await statfs(destinationFolder)
      const freeBytes = Number(disk.bavail) * Number(disk.bsize)
      if (freeBytes < estimatedTotal * 1.15) {
        throw new Error('Not enough free disk space in destination folder.')
      }
    }

    const title = info.basic_info.title ?? 'Untitled Video'
    const channelName = info.basic_info.author ?? 'YouTube'
    const filename =
      request.filename.trim() ||
      formatDownloadFilename('{title}', { title, channelName, qualityLabel: request.qualityLabel }, request.container)
    const finalName = filename.endsWith(`.${request.container}`)
      ? filename
      : `${filename}.${request.container}`
    const outputPath = join(destinationFolder, finalName)

    const job: DownloadJob = {
      id: randomUUID(),
      profileId: request.profileId,
      videoId: request.videoId,
      title,
      channelName,
      thumbnailUrl:
        request.preferredThumbnailUrl ||
        pickBestThumbnailUrl(info.basic_info.thumbnail) ||
        `https://i.ytimg.com/vi/${request.videoId}/hqdefault.jpg`,
      kind: request.kind,
      qualityLabel: request.qualityLabel,
      container: request.container,
      outputPath,
      subtitlePaths: [],
      status: 'queued',
      stageText: 'Queued',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: estimatedTotal,
      speedBytesPerSec: 0,
      errorMessage: null,
      durationSeconds: info.basic_info.duration ?? 0,
      watchPositionSeconds: 0,
      createdAt: Date.now(),
      completedAt: null
    }

    this.db.insertDownload(job, request)
    this.emitChange(request.profileId)
    this.pumpQueue()
    return job
  }

  pauseDownload(jobId: string): void {
    const entry = this.db.getDownloadRequest(jobId)
    if (!entry) return
    const active = this.activeTasks.get(jobId)
    if (active) {
      active.paused = true
      active.abort.abort()
    }
    this.liveSpeeds.delete(jobId)
    this.db.updateDownload(jobId, { status: 'paused', stageText: 'Paused' })
    this.emitChange(entry.job.profileId)
    this.pumpQueue()
  }

  resumeDownload(jobId: string): void {
    const entry = this.db.getDownloadRequest(jobId)
    if (!entry) return
    this.db.updateDownload(jobId, {
      status: 'queued',
      stageText: 'Queued',
      errorMessage: null
    })
    this.emitChange(entry.job.profileId)
    this.pumpQueue()
  }

  retryDownload(jobId: string): void {
    this.resumeDownload(jobId)
  }

  async cancelDownload(jobId: string): Promise<void> {
    const entry = this.db.getDownloadRequest(jobId)
    if (!entry) return
    const active = this.activeTasks.get(jobId)
    if (active) {
      active.cancelled = true
      active.abort.abort()
      this.activeTasks.delete(jobId)
    }
    this.liveSpeeds.delete(jobId)
    this.db.updateDownload(jobId, { status: 'cancelled', stageText: 'Cancelled' })
    await this.cleanupTempFiles(entry.job)
    this.emitChange(entry.job.profileId)
    this.pumpQueue()
  }

  async deleteDownload(jobId: string): Promise<void> {
    const entry = this.db.getDownloadRequest(jobId)
    if (!entry) return
    const active = this.activeTasks.get(jobId)
    if (active) {
      active.cancelled = true
      active.abort.abort()
      this.activeTasks.delete(jobId)
    }
    this.liveSpeeds.delete(jobId)
    await rm(entry.job.outputPath, { force: true }).catch(() => undefined)
    for (const subPath of entry.job.subtitlePaths) {
      await rm(subPath, { force: true }).catch(() => undefined)
    }
    await this.cleanupTempFiles(entry.job)
    this.db.deleteDownload(jobId)
    this.emitChange(entry.job.profileId)
  }

  private pumpQueue(): void {
    const maxParallel = Math.max(1, this.db.getSettings().parallelDownloads)
    const activeCount = this.activeTasks.size
    if (activeCount >= maxParallel) return

    const queued = this.db
      .listDownloads()
      .filter((j) => j.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt)

    for (const job of queued.slice(0, maxParallel - activeCount)) {
      const entry = this.db.getDownloadRequest(job.id)
      if (!entry) continue
      const task: ActiveTask = {
        abort: new AbortController(),
        paused: false,
        cancelled: false
      }
      this.activeTasks.set(job.id, task)
      void this.runJob(entry.job, entry.request, task)
    }
  }

  private async runJob(
    job: DownloadJob,
    request: StartDownloadRequest,
    task: ActiveTask
  ): Promise<void> {
    const partVideo = `${job.outputPath}.video.part`
    const partAudio = `${job.outputPath}.audio.part`
    const coverPath = `${job.outputPath}.cover.jpg`
    let jobSettled = false

    try {
      this.db.updateDownload(job.id, {
        status: 'downloading',
        stageText: 'Fetching stream info…',
        errorMessage: null
      })
      this.emitChange(job.profileId)

      const innertube = await this.getClient(job.profileId)
      const chunksPerFile = Math.max(1, Math.min(8, this.db.getSettings().chunksPerFile))

      let downloadedVideo = 0
      let downloadedAudio = 0
      let totalBytes = job.totalBytes

      const updateOverallProgress = (stageText: string, speedBps: number): void => {
        if (jobSettled || task.paused || task.cancelled || task.abort.signal.aborted) return
        const done = downloadedVideo + downloadedAudio
        const progress = totalBytes > 0 ? Math.min(0.95, (done / totalBytes) * 0.92) : 0
        this.liveSpeeds.set(job.id, speedBps)
        this.db.updateDownload(job.id, {
          status: 'downloading',
          stageText,
          downloadedBytes: done,
          totalBytes,
          progress
        })
        this.emitChange(job.profileId)
      }

      let usedSource: ResolvedDownloadSource | null = null
      let hasVideo = false
      let lastStreamError: unknown = null

      for (const client of DOWNLOAD_CLIENTS) {
        if (task.abort.signal.aborted) return
        try {
          const source = await this.resolveDownloadSource(innertube, job.videoId, [client])
          const videoStream = request.videoItag
            ? source.directVideoStreams.find((s) => s.itag === request.videoItag)
            : undefined
          const audioStream = findSelectedAudioStream(
            source.directAudioStreams,
            request.audioItag,
            request.audioTrackId
          )

          if (request.kind === 'video' && !videoStream) {
            throw new Error('Selected video quality stream is no longer available.')
          }
          if (!audioStream) {
            throw new Error('Selected audio stream is no longer available.')
          }

          downloadedVideo = 0
          downloadedAudio = 0
          totalBytes = (videoStream?.contentLength ?? 0) + (audioStream.contentLength ?? 0)
          const headers = { 'User-Agent': source.userAgent }

          if (videoStream) {
            await downloadStreamChunked({
              stream: videoStream,
              destPath: partVideo,
              chunks: chunksPerFile,
              headers,
              signal: task.abort.signal,
              onProgress: (bytes, speed) => {
                downloadedVideo = bytes
                updateOverallProgress('Downloading video…', speed)
              }
            })
          }

          await downloadStreamChunked({
            stream: audioStream,
            destPath: partAudio,
            chunks: Math.min(2, chunksPerFile),
            headers,
            signal: task.abort.signal,
            onProgress: (bytes, speed) => {
              downloadedAudio = bytes
              updateOverallProgress(
                request.kind === 'audio' ? 'Downloading audio…' : 'Downloading audio track…',
                speed
              )
            }
          })

          usedSource = source
          hasVideo = Boolean(videoStream)
          break
        } catch (error) {
          if (task.abort.signal.aborted || task.paused || task.cancelled) throw error
          lastStreamError = error
          const canFallback =
            error instanceof HttpStatusError && (error.status === 403 || error.status === 410)
          if (!canFallback && client !== DOWNLOAD_CLIENTS[0]) throw error
        }
      }

      if (!usedSource) {
        throw lastStreamError instanceof Error ? lastStreamError : new Error('Download failed.')
      }

      if (task.abort.signal.aborted) return

      // Download cover art + optional subtitles
      await downloadSimpleFile(job.thumbnailUrl, coverPath, task.abort.signal).catch(
        () => undefined
      )

      const subtitlePaths: string[] = []
      if (request.subtitleLangs.length > 0) {
        let captionTracks = usedSource.info.captions?.caption_tracks ?? []
        if (captionTracks.length === 0) {
          const webInfo = await innertube.getBasicInfo(job.videoId).catch(() => null)
          captionTracks = webInfo?.captions?.caption_tracks ?? []
        }
        for (const lang of request.subtitleLangs) {
          const track = captionTracks.find((t) => t.language_code === lang && t.base_url)
          if (!track) continue
          const subUrl = track.base_url.includes('fmt=')
            ? track.base_url
            : `${track.base_url}&fmt=vtt`
          const subFile = `${job.outputPath.replace(/\.[^.]+$/, '')}.${lang}.vtt`
          const ok = await downloadSimpleFile(subUrl, subFile, task.abort.signal).catch(
            () => false
          )
          if (ok) subtitlePaths.push(subFile)
        }
      }

      this.liveSpeeds.delete(job.id)
      this.db.updateDownload(job.id, {
        status: 'muxing',
        stageText: 'Muxing with ffmpeg…',
        progress: 0.96,
        subtitlePaths
      })
      this.emitChange(job.profileId)

      await muxWithFfmpeg({
        kind: request.kind,
        container: request.container,
        partVideo: hasVideo ? partVideo : null,
        partAudio,
        coverPath,
        outputPath: job.outputPath,
        title: job.title,
        artist: job.channelName,
        signal: task.abort.signal
      })

      const finalStat = await stat(job.outputPath)
      if (finalStat.size <= 0) {
        throw new Error('Muxed output file is empty.')
      }

      await this.cleanupTempFiles(job)
      jobSettled = true
      this.db.updateDownload(job.id, {
        status: 'completed',
        stageText: 'Ready offline',
        progress: 1,
        downloadedBytes: finalStat.size,
        totalBytes: finalStat.size,
        completedAt: Date.now(),
        subtitlePaths
      })
      this.emitChange(job.profileId)

      if (Notification.isSupported()) {
        new Notification({
          title: 'Download finished',
          body: `${basename(job.outputPath)} is ready for offline playback.`
        }).show()
      }
    } catch (error) {
      jobSettled = true
      this.liveSpeeds.delete(job.id)
      if (task.paused || task.cancelled) return
      const message = error instanceof Error ? error.message : 'Download failed.'
      this.db.updateDownload(job.id, {
        status: 'error',
        stageText: 'Failed',
        errorMessage: message
      })
      this.emitChange(job.profileId)
    } finally {
      jobSettled = true
      this.activeTasks.delete(job.id)
      this.pumpQueue()
    }
  }

  private async cleanupTempFiles(job: DownloadJob): Promise<void> {
    await Promise.all([
      rm(`${job.outputPath}.video.part`, { force: true }).catch(() => undefined),
      rm(`${job.outputPath}.audio.part`, { force: true }).catch(() => undefined),
      rm(`${job.outputPath}.cover.jpg`, { force: true }).catch(() => undefined)
    ])
  }
}

function findSelectedAudioStream(
  audioStreams: DirectStreamOption[],
  audioItag: number | null,
  audioTrackId?: string | null
): DirectStreamOption | undefined {
  if (audioTrackId) {
    const forTrack = audioStreams.filter(
      (s) => s.audioTrackId === audioTrackId || s.audioLanguageCode === audioTrackId
    )
    if (forTrack.length > 0) {
      if (audioItag) {
        const exact = forTrack.find((s) => s.itag === audioItag)
        if (exact) return exact
      }
      return forTrack[0]
    }
  }
  if (!audioItag) return undefined
  const matching = audioStreams.filter((s) => s.itag === audioItag)
  return matching.find((s) => s.isOriginalAudio) ?? matching[0]
}

async function downloadSimpleFile(
  url: string,
  destPath: string,
  signal: AbortSignal
): Promise<boolean> {
  const res = await fetch(url, { signal })
  if (!res.ok) return false
  const buf = Buffer.from(await res.arrayBuffer())
  const fh = await open(destPath, 'w')
  try {
    await fh.writeFile(buf)
  } finally {
    await fh.close()
  }
  return true
}

async function muxWithFfmpeg(params: {
  kind: 'video' | 'audio'
  container: string
  partVideo: string | null
  partAudio: string
  coverPath: string
  outputPath: string
  title: string
  artist: string
  signal: AbortSignal
}): Promise<void> {
  if (!ffmpegPath) {
    throw new Error('Bundled ffmpeg binary was not found.')
  }
  const binary = ffmpegPath.replace('app.asar', 'app.asar.unpacked')

  const hasCover = await stat(params.coverPath)
    .then((s) => s.size > 0)
    .catch(() => false)

  const args: string[] = ['-y']

  if (params.kind === 'video' && params.partVideo) {
    args.push('-i', params.partVideo, '-i', params.partAudio)
    if (hasCover && params.container === 'mp4') {
      args.push('-i', params.coverPath)
      args.push('-map', '0:v:0', '-map', '1:a:0', '-map', '2:v:0')
      args.push('-c:v:0', 'copy', '-c:a:0', 'copy', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic')
    } else {
      args.push('-map', '0:v:0', '-map', '1:a:0', '-c', 'copy')
    }
  } else {
    args.push('-i', params.partAudio)
    if (params.container === 'opus') {
      args.push('-vn', '-c:a', 'copy')
    } else {
      if (hasCover) {
        args.push('-i', params.coverPath)
        args.push('-map', '0:a:0', '-map', '1:v:0', '-c:a', 'copy', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic')
      } else {
        args.push('-vn', '-c:a', 'copy')
      }
    }
  }

  args.push('-metadata', `title=${params.title}`)
  args.push('-metadata', `artist=${params.artist}`)
  if (params.container === 'mp4' || params.container === 'm4a') {
    args.push('-movflags', '+faststart')
  }
  args.push(params.outputPath)

  await new Promise<void>((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    const onAbort = (): void => {
      child.kill('SIGKILL')
      reject(new Error('Muxing aborted'))
    }
    params.signal.addEventListener('abort', onAbort, { once: true })
    child.on('exit', (code) => {
      params.signal.removeEventListener('abort', onAbort)
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-300)}`))
    })
    child.on('error', (err) => {
      params.signal.removeEventListener('abort', onAbort)
      reject(err)
    })
  })
}
