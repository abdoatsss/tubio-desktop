import shaka from 'shaka-player/dist/shaka-player.compiled'
import {
  SabrUmpProcessor,
  type RequestFilter,
  type ResponseFilter,
  type SabrPlayerAdapter,
  type SabrRequestMetadata,
  type UmpProcessingResult
} from 'googlevideo/sabr-streaming-adapter'
import type { SabrFormat } from 'googlevideo/shared-types'
import {
  type CacheManager,
  createSegmentCacheKeyFromMetadata,
  getUniqueFormatId,
  type RequestMetadataManager
} from 'googlevideo/utils'

interface ShakaResponseArgs {
  uri: string
  request: shaka.extern.Request
  requestType: shaka.net.NetworkingEngine.RequestType
  response: Response
  arrayBuffer?: Uint8Array | ArrayBuffer
}

function isGoogleVideoURL(url: string): boolean {
  if (url.startsWith('sabr://')) {
    return true
  }

  const [urlPart = '', queryPart = ''] = url.split('?')
  if (urlPart.endsWith('/videoplayback')) {
    const params = new URLSearchParams(queryPart)
    return (
      params.get('source') === 'youtube' ||
      params.has('sabr') ||
      params.has('lsig') ||
      params.has('expire')
    )
  }
  if (urlPart.includes('/videoplayback/')) {
    const pathParts = urlPart.split('/')
    return ['videoplayback', 'sabr', 'lsig', 'expire'].some((part) =>
      pathParts.includes(part)
    )
  }
  return false
}

function headersToGenericObject(headers: Headers): Record<string, string> {
  const headersObj: Record<string, string> = {}
  headers.forEach((value, key) => {
    headersObj[key.trim()] = value
  })
  return headersObj
}

function createRecoverableError(
  message: string,
  info?: Record<string, unknown>
): shaka.util.Error {
  return new shaka.util.Error(
    shaka.util.Error.Severity.RECOVERABLE,
    shaka.util.Error.Category.NETWORK,
    shaka.util.Error.Code.HTTP_ERROR,
    message,
    { info }
  )
}

function makeResponse(
  headers: Record<string, string>,
  data: BufferSource,
  status: number,
  uri: string,
  responseURL: string,
  request: shaka.extern.Request,
  requestType: shaka.net.NetworkingEngine.RequestType
): shaka.extern.Response & { originalRequest: shaka.extern.Request } {
  if (status >= 200 && status <= 299 && status !== 202) {
    return {
      uri: responseURL || uri,
      originalUri: uri,
      data,
      status,
      headers,
      originalRequest: request,
      fromCache: Boolean(headers['x-shaka-from-cache'])
    }
  }

  let responseText: string | null = null
  try {
    responseText = shaka.util.StringUtils.fromBytesAutoDetect(data)
  } catch {
    // Ignore decode errors for error bodies
  }

  const severity =
    status === 401 || status === 403
      ? shaka.util.Error.Severity.CRITICAL
      : shaka.util.Error.Severity.RECOVERABLE

  throw new shaka.util.Error(
    severity,
    shaka.util.Error.Category.NETWORK,
    shaka.util.Error.Code.BAD_HTTP_STATUS,
    uri,
    status,
    responseText,
    headers,
    requestType,
    responseURL || uri
  )
}

function toFetchBody(body: ArrayBuffer | ArrayBufferView | null | undefined): BodyInit | undefined {
  if (!body) return undefined
  if (body instanceof ArrayBuffer) return body
  const copy = new Uint8Array(body.byteLength)
  copy.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength))
  return copy as unknown as BodyInit
}

function toResponseBuffer(data: Uint8Array | ArrayBuffer | undefined): BufferSource {
  if (!data) return new ArrayBuffer(0)
  if (data instanceof ArrayBuffer) return data
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  return copy
}

export class ShakaPlayerAdapter implements SabrPlayerAdapter {
  private static schemeOwner: ShakaPlayerAdapter | null = null
  private player: shaka.Player | null = null
  private requestMetadataManager?: RequestMetadataManager
  private cacheManager?: CacheManager
  private activeControllers = new Set<AbortController>()

  private requestFilter?: (
    type: shaka.net.NetworkingEngine.RequestType,
    request: shaka.extern.Request,
    context?: shaka.extern.RequestContext
  ) => Promise<void>

  private responseFilter?: (
    type: shaka.net.NetworkingEngine.RequestType,
    response: shaka.extern.Response,
    context?: shaka.extern.RequestContext
  ) => Promise<void>

  initialize(
    player: shaka.Player,
    requestMetadataManager: RequestMetadataManager,
    cacheManager: CacheManager
  ): void {
    this.player = player
    this.requestMetadataManager = requestMetadataManager
    this.cacheManager = cacheManager

    if (!shaka.net.HttpFetchPlugin.isSupported()) {
      throw new Error('Fetch API is not supported in this runtime.')
    }

    ShakaPlayerAdapter.schemeOwner = this
    for (const scheme of ['http', 'https', 'sabr']) {
      shaka.net.NetworkingEngine.registerScheme(
        scheme,
        this.parseRequest.bind(this),
        shaka.net.NetworkingEngine.PluginPriority.PREFERRED
      )
    }
  }

  private parseRequest(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    config: shaka.extern.SchemePluginConfig
  ): shaka.extern.IAbortableOperation<shaka.extern.Response> {
    const headers = new Headers()
    for (const [key, value] of Object.entries(request.headers)) {
      headers.append(key, value)
    }

    const controller = new AbortController()
    this.activeControllers.add(controller)

    const init: RequestInit = {
      body: toFetchBody(request.body),
      headers,
      method: request.method,
      signal: controller.signal,
      credentials: request.allowCrossSiteCredentials ? 'include' : undefined
    }

    const abortStatus = { canceled: false, timedOut: false }
    const minBytes = config.minBytesForProgressEvents || 0

    const pendingRequest = this.executeRequest(
      uri,
      request,
      requestType,
      init,
      controller,
      abortStatus,
      progressUpdated,
      headersReceived,
      minBytes
    ).finally(() => {
      this.activeControllers.delete(controller)
    })

    const operation = new shaka.util.AbortableOperation(pendingRequest, () => {
      abortStatus.canceled = true
      controller.abort()
      return Promise.resolve()
    })

    const timeoutMs = request.retryParameters.timeout
    if (timeoutMs) {
      const timer = new shaka.util.Timer(() => {
        abortStatus.timedOut = true
        controller.abort()
      })
      timer.tickAfter(timeoutMs / 1000)
      void operation.finally(() => timer.stop())
    }

    return operation
  }

  private handleCachedRequest(
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    requestType: shaka.net.NetworkingEngine.RequestType
  ): shaka.extern.Response | null {
    if (!requestMetadata.byteRange || !this.cacheManager) {
      return null
    }

    const segmentKey = createSegmentCacheKeyFromMetadata(requestMetadata)
    const rawBuffer = (
      requestMetadata.isInit
        ? this.cacheManager.getInitSegment(segmentKey)
        : this.cacheManager.getSegment(segmentKey)
    )?.buffer

    if (!rawBuffer || !(rawBuffer instanceof ArrayBuffer)) {
      return null
    }

    const arrayBuffer = requestMetadata.isInit
      ? rawBuffer.slice(
          requestMetadata.byteRange.start,
          requestMetadata.byteRange.end + 1
        )
      : rawBuffer

    const headers: Record<string, string> = {
      'content-type': requestMetadata.format?.mimeType?.split(';')[0] ?? '',
      'content-length': arrayBuffer.byteLength.toString(),
      'x-shaka-from-cache': 'true'
    }

    headersReceived(headers)
    progressUpdated(0, arrayBuffer.byteLength, 0)
    return makeResponse(headers, arrayBuffer, 200, uri, uri, request, requestType)
  }

  private async handleUmpResponse(
    response: Response,
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    abortController: AbortController,
    minBytes: number
  ): Promise<shaka.extern.Response> {
    let lastTime = Date.now()
    const sabrUmpReader = new SabrUmpProcessor(requestMetadata, this.cacheManager)

    const checkResultIntegrity = (result: UmpProcessingResult): void => {
      if (
        !result.data &&
        (Boolean(requestMetadata.error) ||
          requestMetadata.streamInfo?.streamProtectionStatus?.status === 3) &&
        !requestMetadata.streamInfo?.sabrContextUpdate
      ) {
        throw createRecoverableError('Server streaming error', {
          error: requestMetadata.error
        })
      }
    }

    const shouldReturnEmptyResponse = (): boolean =>
      Boolean(
        requestMetadata.isSABR &&
          (requestMetadata.streamInfo?.redirect ||
            requestMetadata.streamInfo?.sabrContextUpdate)
      )

    try {
      if (!response.body) {
        const arrayBuffer = await response.arrayBuffer()
        progressUpdated(Date.now() - lastTime, arrayBuffer.byteLength, 0)
        const result = await sabrUmpReader.processChunk(new Uint8Array(arrayBuffer))
        if (result) {
          checkResultIntegrity(result)
          return this.createShakaResponse({
            uri,
            request,
            requestType,
            response,
            arrayBuffer: result.data
          })
        }
        if (shouldReturnEmptyResponse()) {
          return this.createShakaResponse({ uri, request, requestType, response })
        }
        throw createRecoverableError('Empty UMP response')
      }

      const reader = response.body.getReader()
      let loaded = 0
      let lastLoaded = 0
      let contentLength: string | undefined

      while (!abortController.signal.aborted) {
        let readObj: ReadableStreamReadResult<Uint8Array>
        try {
          readObj = await reader.read()
        } catch {
          break
        }

        const { value, done } = readObj
        if (done) {
          if (shouldReturnEmptyResponse()) {
            return this.createShakaResponse({ uri, request, requestType, response })
          }
          throw createRecoverableError('Empty UMP stream')
        }

        const result = await sabrUmpReader.processChunk(value)
        const segmentInfo = sabrUmpReader.getSegmentInfo()

        if (segmentInfo) {
          if (!contentLength) {
            contentLength = segmentInfo.mediaHeader.segmentLengthBytes
          }
          loaded += segmentInfo.lastChunkSize || 0
          segmentInfo.lastChunkSize = 0
        }

        const currentTime = Date.now()
        const chunkSize = loaded - lastLoaded
        if ((currentTime - lastTime > 100 && chunkSize >= minBytes) || result) {
          if (result) checkResultIntegrity(result)
          if (contentLength) {
            const remaining = result ? 0 : Number.parseInt(contentLength, 10) - loaded
            try {
              progressUpdated(currentTime - lastTime, chunkSize, remaining)
            } finally {
              lastLoaded = loaded
              lastTime = currentTime
            }
          }
        }

        if (result) {
          abortController.abort()
          return this.createShakaResponse({
            uri,
            request,
            requestType,
            response,
            arrayBuffer: result.data
          })
        }
      }

      throw createRecoverableError('UMP stream aborted without segment result')
    } finally {
      sabrUmpReader.dispose()
    }
  }

  private async executeRequest(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    init: RequestInit,
    abortController: AbortController,
    abortStatus: { canceled: boolean; timedOut: boolean },
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    minBytes: number
  ): Promise<shaka.extern.Response> {
    try {
      const requestMetadata = this.requestMetadataManager?.getRequestMetadata(uri)
      if (requestMetadata) {
        const cached = this.handleCachedRequest(
          requestMetadata,
          uri,
          request,
          progressUpdated,
          headersReceived,
          requestType
        )
        if (cached) return cached
      }

      const response = await fetch(uri, init)
      headersReceived(headersToGenericObject(response.headers))

      if (
        requestMetadata &&
        init.method !== 'HEAD' &&
        response.headers.get('content-type') === 'application/vnd.yt-ump'
      ) {
        return await this.handleUmpResponse(
          response,
          requestMetadata,
          uri,
          request,
          requestType,
          progressUpdated,
          abortController,
          minBytes
        )
      }

      const lastTime = Date.now()
      const arrayBuffer = await response.arrayBuffer()
      progressUpdated(Date.now() - lastTime, arrayBuffer.byteLength, 0)

      return this.createShakaResponse({
        uri,
        request,
        requestType,
        response,
        arrayBuffer
      })
    } catch (error) {
      if (abortStatus.canceled) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.OPERATION_ABORTED,
          uri,
          requestType
        )
      }
      if (abortStatus.timedOut) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.TIMEOUT,
          uri,
          requestType
        )
      }
      throw new shaka.util.Error(
        shaka.util.Error.Severity.RECOVERABLE,
        shaka.util.Error.Category.NETWORK,
        shaka.util.Error.Code.HTTP_ERROR,
        uri,
        error,
        requestType
      )
    }
  }

  private requirePlayer(): shaka.Player {
    if (!this.player) {
      throw new Error('Shaka Player is not initialized')
    }
    return this.player
  }

  getPlayerTime(): number {
    return this.requirePlayer().getMediaElement()?.currentTime ?? 0
  }

  getPlaybackRate(): number {
    return this.requirePlayer().getPlaybackRate()
  }

  getBandwidthEstimate(): number {
    return this.requirePlayer().getStats().estimatedBandwidth
  }

  getActiveTrackFormats(
    activeFormat: SabrFormat,
    sabrFormats: SabrFormat[]
  ): { videoFormat?: SabrFormat; audioFormat?: SabrFormat } {
    const activeVariant = this.requirePlayer().getVariantTracks().find((track) => {
      const targetId = getUniqueFormatId(activeFormat)
      return (
        targetId === (activeFormat.width ? track.originalVideoId : track.originalAudioId)
      )
    })

    if (!activeVariant) {
      return { videoFormat: undefined, audioFormat: undefined }
    }

    const formatMap = new Map(sabrFormats.map((f) => [getUniqueFormatId(f), f]))
    return {
      videoFormat: activeVariant.originalVideoId
        ? formatMap.get(activeVariant.originalVideoId)
        : undefined,
      audioFormat: activeVariant.originalAudioId
        ? formatMap.get(activeVariant.originalAudioId)
        : undefined
    }
  }

  registerRequestInterceptor(interceptor: RequestFilter): void {
    const networkingEngine = this.requirePlayer().getNetworkingEngine()
    if (!networkingEngine) return

    this.requestFilter = async (type, request, context) => {
      const uri = request.uris[0]
      if (
        type !== shaka.net.NetworkingEngine.RequestType.SEGMENT ||
        !uri ||
        !isGoogleVideoURL(uri)
      ) {
        return
      }

      const modified = await interceptor({
        headers: request.headers,
        url: uri,
        method: request.method,
        segment: {
          getStartTime: () => context?.segment?.getStartTime() ?? null,
          isInit: () => !context?.segment
        },
        body: request.body ?? undefined
      })

      if (modified) {
        request.uris = modified.url ? [modified.url] : request.uris
        request.method = modified.method || request.method
        request.headers = modified.headers || request.headers
        request.body = modified.body ?? request.body
      }
    }

    networkingEngine.registerRequestFilter(this.requestFilter)
  }

  registerResponseInterceptor(interceptor: ResponseFilter): void {
    const player = this.requirePlayer()
    const networkingEngine = player.getNetworkingEngine()
    if (!networkingEngine) return

    this.responseFilter = async (type, response, context) => {
      if (
        type !== shaka.net.NetworkingEngine.RequestType.SEGMENT ||
        !isGoogleVideoURL(response.uri)
      ) {
        return
      }

      const originalUrl = response.originalRequest.uris[0] ?? response.uri
      const modified = await interceptor({
        url: originalUrl,
        method: response.originalRequest.method,
        headers: response.headers,
        data: response.data,
        makeRequest: async (url: string, headers: Record<string, string>) => {
          const retryParams = player.getConfiguration().streaming.retryParameters
          const redirectReq = shaka.net.NetworkingEngine.makeRequest([url], retryParams)
          Object.assign(redirectReq.headers, headers)

          const op = networkingEngine.request(type, redirectReq, context)
          const redirectRes = await op.promise
          return {
            url: redirectRes.uri,
            method: redirectRes.originalRequest.method,
            headers: redirectRes.headers,
            data: redirectRes.data
          }
        }
      })

      if (modified) {
        response.data = modified.data ?? response.data
        Object.assign(response.headers, modified.headers)
      }
    }

    networkingEngine.registerResponseFilter(this.responseFilter)
  }

  createShakaResponse(args: ShakaResponseArgs): shaka.extern.Response {
    return makeResponse(
      headersToGenericObject(args.response.headers),
      toResponseBuffer(args.arrayBuffer),
      args.response.status,
      args.uri,
      args.response.url,
      args.request,
      args.requestType
    )
  }

  dispose(): void {
    for (const controller of this.activeControllers) {
      controller.abort()
    }
    this.activeControllers.clear()

    if (this.player) {
      const networkingEngine = this.player.getNetworkingEngine()
      if (networkingEngine && this.requestFilter && this.responseFilter) {
        networkingEngine.unregisterRequestFilter(this.requestFilter)
        networkingEngine.unregisterResponseFilter(this.responseFilter)
      }
      if (ShakaPlayerAdapter.schemeOwner === this) {
        shaka.net.NetworkingEngine.unregisterScheme('http')
        shaka.net.NetworkingEngine.unregisterScheme('https')
        shaka.net.NetworkingEngine.unregisterScheme('sabr')
        ShakaPlayerAdapter.schemeOwner = null
      }
      this.player = null
    }
  }
}
