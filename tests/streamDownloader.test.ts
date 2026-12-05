import { mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { downloadStreamChunked, HttpStatusError } from '../src/main/downloads/streamDownloader'
import {
  extractDecipheredDirectStreams,
  extractDirectStreams
} from '../src/main/youtube/playerLoader'
import type { DirectStreamOption } from '@shared/types'

function makeStream(url: string, contentLength: number): DirectStreamOption {
  return {
    itag: 137,
    url,
    mimeType: 'video/mp4; codecs="avc1.640028"',
    qualityLabel: '1080p',
    height: 1080,
    fps: 30,
    hasVideo: true,
    hasAudio: false,
    bitrate: 4_000_000,
    contentLength
  }
}

function makePayload(size: number): Uint8Array {
  const buf = new Uint8Array(size)
  for (let i = 0; i < size; i += 1) {
    buf[i] = (i * 31 + 7) & 0xff
  }
  return buf
}

function parseRange(header: string | null): [number, number] {
  const match = /^bytes=(\d+)-(\d+)$/.exec(header ?? '')
  if (!match) throw new Error(`Unexpected Range header: ${header}`)
  return [Number(match[1]), Number(match[2])]
}

describe('downloadStreamChunked', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('downloads multi-megabyte stream across concurrent chunks and assembles exact bytes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tubio-dl-test-'))
    tempDirs.push(dir)
    const destPath = join(dir, 'video.part')

    const total = 2 * 1024 * 1024 + 500
    const payload = makePayload(total)
    const seenRanges: Array<[number, number]> = []

    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers)
      const [start, end] = parseRange(headers.get('Range'))
      seenRanges.push([start, end])
      const slice = payload.subarray(start, end + 1)
      return new Response(Buffer.from(slice), {
        status: 206,
        headers: { 'Content-Range': `bytes ${start}-${end}/${total}` }
      })
    }

    let lastBytes = 0
    await downloadStreamChunked({
      stream: makeStream('https://example.test/video', total),
      destPath,
      chunks: 4,
      headers: { 'User-Agent': 'TestUA' },
      signal: new AbortController().signal,
      fetchImpl: mockFetch,
      onProgress: (bytes) => {
        lastBytes = bytes
      }
    })

    expect(seenRanges).toHaveLength(4)
    expect(lastBytes).toBe(total)
    const written = new Uint8Array(await readFile(destPath))
    expect(written).toEqual(payload)
  })

  it('retries a chunk from exact offset after a premature stream EOF', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tubio-dl-test-'))
    tempDirs.push(dir)
    const destPath = join(dir, 'video.part')

    const total = 2 * 1024 * 1024 + 100
    const payload = makePayload(total)
    let droppedOnce = false
    const seenRanges: Array<[number, number]> = []

    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers)
      const [start, end] = parseRange(headers.get('Range'))
      seenRanges.push([start, end])

      if (!droppedOnce && start > 0) {
        droppedOnce = true
        const partialEnd = Math.min(end, start + 1024)
        return new Response(Buffer.from(payload.subarray(start, partialEnd)), { status: 206 })
      }
      return new Response(Buffer.from(payload.subarray(start, end + 1)), { status: 206 })
    }

    await downloadStreamChunked({
      stream: makeStream('https://example.test/video', total),
      destPath,
      chunks: 2,
      signal: new AbortController().signal,
      fetchImpl: mockFetch,
      maxChunkRetries: 2,
      onProgress: () => undefined
    })

    expect(seenRanges.length).toBe(3)
    const written = new Uint8Array(await readFile(destPath))
    expect(written).toEqual(payload)
  })

  it('fails fast with HttpStatusError on 403 without retrying', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tubio-dl-test-'))
    tempDirs.push(dir)
    const destPath = join(dir, 'video.part')

    const total = 2 * 1024 * 1024 + 100
    let calls = 0

    const mockFetch: typeof fetch = async (_input, init) => {
      calls += 1
      const headers = new Headers(init?.headers)
      const [start] = parseRange(headers.get('Range'))
      if (start > 0) {
        return new Response('Forbidden', { status: 403 })
      }
      return new Response(Buffer.alloc(Math.ceil(total / 2)), { status: 206 })
    }

    await expect(
      downloadStreamChunked({
        stream: makeStream('https://example.test/video', total),
        destPath,
        chunks: 2,
        signal: new AbortController().signal,
        fetchImpl: mockFetch,
        maxChunkRetries: 3,
        onProgress: () => undefined
      })
    ).rejects.toBeInstanceOf(HttpStatusError)

    expect(calls).toBe(2)
  })

  it('aborts sibling chunks immediately when one chunk fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tubio-dl-test-'))
    tempDirs.push(dir)
    const destPath = join(dir, 'video.part')

    const total = 2 * 1024 * 1024 + 100
    let siblingAborted = false
    let markSiblingStarted!: () => void
    const siblingStarted = new Promise<void>((resolve) => {
      markSiblingStarted = resolve
    })

    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers)
      const [start] = parseRange(headers.get('Range'))
      if (start > 0) {
        await siblingStarted
        return new Response('Forbidden', { status: 403 })
      }
      if (init?.signal?.aborted) {
        siblingAborted = true
        throw new DOMException('Aborted', 'AbortError')
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            siblingAborted = true
            controller.error(new DOMException('Aborted', 'AbortError'))
          })
          markSiblingStarted()
        }
      })
      return new Response(stream, { status: 206 })
    }

    await expect(
      downloadStreamChunked({
        stream: makeStream('https://example.test/video', total),
        destPath,
        chunks: 2,
        signal: new AbortController().signal,
        fetchImpl: mockFetch,
        onProgress: () => undefined
      })
    ).rejects.toBeInstanceOf(HttpStatusError)

    expect(siblingAborted).toBe(true)
  })

  it('rejects HTTP 200 on non-zero chunk offsets to prevent file corruption', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tubio-dl-test-'))
    tempDirs.push(dir)
    const destPath = join(dir, 'video.part')

    const total = 2 * 1024 * 1024 + 100
    const mockFetch: typeof fetch = async () => new Response(Buffer.alloc(100), { status: 200 })

    await expect(
      downloadStreamChunked({
        stream: makeStream('https://example.test/video', total),
        destPath,
        chunks: 2,
        signal: new AbortController().signal,
        fetchImpl: mockFetch,
        onProgress: () => undefined
      })
    ).rejects.toThrow(/ignored Range/)
  })
})

describe('extractDirectStreams & extractDecipheredDirectStreams', () => {
  it('prefers original non-dubbed non-DRC audio tracks when multiple tracks exist', async () => {
    const formats = [
      {
        itag: 140,
        url: 'https://a/dubbed-ar',
        mime_type: 'audio/mp4; codecs="mp4a.40.2"',
        has_video: false,
        has_audio: true,
        bitrate: 130000,
        is_dubbed: true,
        is_original: false
      },
      {
        itag: 140,
        url: 'https://a/original-drc',
        mime_type: 'audio/mp4; codecs="mp4a.40.2"',
        has_video: false,
        has_audio: true,
        bitrate: 129000,
        is_dubbed: false,
        is_original: true,
        is_drc: true
      },
      {
        itag: 140,
        url: 'https://a/original-clean',
        mime_type: 'audio/mp4; codecs="mp4a.40.2"',
        has_video: false,
        has_audio: true,
        bitrate: 128000,
        is_dubbed: false,
        is_original: true,
        is_drc: false
      }
    ]

    const syncResult = extractDirectStreams(formats)
    expect(syncResult.directAudioStreams.map((a) => a.url)).toEqual(['https://a/original-clean'])

    const ciphered = await extractDecipheredDirectStreams(
      [
        {
          itag: 137,
          signature_cipher: 's=abc&url=https%3A%2F%2Fv%2F1080',
          mime_type: 'video/mp4; codecs="avc1.640028"',
          quality_label: '1080p',
          height: 1080,
          has_video: true,
          has_audio: false,
          bitrate: 4000000,
          decipher: async () => 'https://v/1080?sig=deciphered'
        },
        ...formats
      ],
      {} as never
    )
    expect(ciphered.directVideoStreams[0]?.url).toBe('https://v/1080?sig=deciphered')
    expect(ciphered.directAudioStreams.map((a) => a.url)).toEqual(['https://a/original-clean'])
  })
})
