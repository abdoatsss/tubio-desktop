import { createWriteStream } from 'fs'
import { open, stat } from 'fs/promises'
import type { DirectStreamOption } from '@shared/types'

export class HttpStatusError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpStatusError'
    this.status = status
  }
}

export interface StreamDownloadParams {
  stream: DirectStreamOption
  destPath: string
  chunks: number
  headers?: Record<string, string>
  signal: AbortSignal
  onProgress: (downloadedBytes: number, speedBps: number) => void
  fetchImpl?: typeof fetch
  maxChunkRetries?: number
}

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])

function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status)
}

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true
  return error instanceof Error && error.name === 'AbortError'
}

async function delayWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function downloadStreamChunked(params: StreamDownloadParams): Promise<void> {
  const fetchFn = params.fetchImpl ?? fetch
  const baseHeaders = {
    Accept: '*/*',
    ...(params.headers ?? {})
  }
  const totalLength = params.stream.contentLength
  if (!totalLength || totalLength <= 2 * 1024 * 1024 || params.chunks <= 1) {
    await downloadSequentialWithResume({
      url: params.stream.url,
      expectedLength: totalLength,
      destPath: params.destPath,
      headers: baseHeaders,
      signal: params.signal,
      onProgress: params.onProgress,
      fetchImpl: fetchFn
    })
    return
  }

  // Pre-allocate destination file and download byte ranges concurrently
  const fh = await open(params.destPath, 'w+')
  try {
    await fh.truncate(totalLength)
  } finally {
    await fh.close()
  }

  const chunkCount = params.chunks
  const chunkSize = Math.ceil(totalLength / chunkCount)
  const chunkProgress = new Array<number>(chunkCount).fill(0)
  const startedAt = Date.now()
  let lastEmit = 0
  const maxRetries = params.maxChunkRetries ?? 3

  const chunkAbort = new AbortController()
  const onParentAbort = (): void => {
    chunkAbort.abort()
  }
  if (params.signal.aborted) {
    chunkAbort.abort()
  } else {
    params.signal.addEventListener('abort', onParentAbort, { once: true })
  }

  const report = (force = false): void => {
    if (chunkAbort.signal.aborted) return
    const now = Date.now()
    if (!force && now - lastEmit < 250) return
    lastEmit = now
    const sum = chunkProgress.reduce((a, b) => a + b, 0)
    const elapsedSec = Math.max(0.2, (now - startedAt) / 1000)
    params.onProgress(sum, Math.round(sum / elapsedSec))
  }

  try {
    await Promise.all(
      Array.from({ length: chunkCount }, async (_, idx) => {
        const start = idx * chunkSize
        const end = Math.min(totalLength - 1, (idx + 1) * chunkSize - 1)
        if (start > end) return

        const writer = await open(params.destPath, 'r+')
        let offset = start
        let attempt = 0

        try {
          while (offset <= end) {
            try {
              const res = await fetchFn(params.stream.url, {
                headers: {
                  ...baseHeaders,
                  Range: `bytes=${offset}-${end}`
                },
                signal: chunkAbort.signal
              })

              if (!res.ok || !res.body) {
                throw new HttpStatusError(
                  res.status,
                  `HTTP ${res.status} downloading chunk ${idx + 1}`
                )
              }

              if (offset > 0 && res.status !== 206) {
                throw new HttpStatusError(
                  res.status,
                  `HTTP ${res.status} downloading chunk ${idx + 1} (server ignored Range)`
                )
              }

              const reader = res.body.getReader()
              while (true) {
                const { done, value } = await reader.read()
                if (done) break
                const remaining = end - offset + 1
                if (remaining <= 0) {
                  await reader.cancel().catch(() => undefined)
                  break
                }
                const toWrite = Math.min(value.byteLength, remaining)
                await writer.write(value, 0, toWrite, offset)
                offset += toWrite
                chunkProgress[idx] = offset - start
                report()
                if (offset > end) {
                  await reader.cancel().catch(() => undefined)
                  break
                }
              }

              if (offset <= end) {
                throw new Error(
                  `Chunk ${idx + 1} ended early (${offset - start}/${end - start + 1} bytes)`
                )
              }
            } catch (error) {
              if (isAbortError(error, chunkAbort.signal)) throw error
              if (error instanceof HttpStatusError && !isRetryableStatus(error.status)) {
                chunkAbort.abort()
                throw error
              }
              attempt += 1
              if (attempt > maxRetries) {
                chunkAbort.abort()
                throw error
              }
              await delayWithAbort(300 * attempt, chunkAbort.signal)
            }
          }
        } finally {
          await writer.close()
        }
      })
    )
  } finally {
    params.signal.removeEventListener('abort', onParentAbort)
  }

  report(true)
}

export async function downloadSequentialWithResume(params: {
  url: string
  expectedLength: number | null
  destPath: string
  headers?: Record<string, string>
  signal: AbortSignal
  onProgress: (bytes: number, speedBps: number) => void
  fetchImpl?: typeof fetch
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? fetch
  const baseHeaders = {
    Accept: '*/*',
    ...(params.headers ?? {})
  }

  let existingSize = await stat(params.destPath)
    .then((s) => s.size)
    .catch(() => 0)

  if (params.expectedLength && existingSize === params.expectedLength) {
    params.onProgress(existingSize, 0)
    return
  }
  if (params.expectedLength && existingSize > params.expectedLength) {
    existingSize = 0
  }

  const headers: Record<string, string> = { ...baseHeaders }
  if (existingSize > 0) {
    headers['Range'] = `bytes=${existingSize}-`
  }

  const res = await fetchFn(params.url, { headers, signal: params.signal })
  if (res.status === 416) {
    if (params.expectedLength && existingSize !== params.expectedLength) {
      throw new HttpStatusError(416, 'HTTP 416 range mismatch while resuming stream')
    }
    params.onProgress(existingSize, 0)
    return
  }
  if (!res.ok || !res.body) {
    throw new HttpStatusError(res.status, `HTTP ${res.status} while downloading stream`)
  }

  const appendMode = res.status === 206 && existingSize > 0
  let totalDone = appendMode ? existingSize : 0
  const initialDone = totalDone
  const startedAt = Date.now()
  let lastEmit = 0

  const ws = createWriteStream(params.destPath, { flags: appendMode ? 'a' : 'w' })
  const reader = res.body.getReader()

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      await new Promise<void>((resolve, reject) => {
        ws.write(value, (err) => (err ? reject(err) : resolve()))
      })
      totalDone += value.byteLength
      const now = Date.now()
      if (now - lastEmit >= 250) {
        lastEmit = now
        const elapsed = Math.max(0.2, (now - startedAt) / 1000)
        params.onProgress(totalDone, Math.round((totalDone - initialDone) / elapsed))
      }
    }
  } finally {
    await new Promise<void>((resolve) => ws.end(() => resolve()))
  }

  if (params.expectedLength && totalDone < params.expectedLength) {
    throw new Error(
      `Stream ended early (${totalDone}/${params.expectedLength} bytes downloaded)`
    )
  }

  params.onProgress(totalDone, 0)
}
