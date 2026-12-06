import { createHash } from 'crypto'
import vm from 'node:vm'
import { clipboard, shell } from 'electron'
import QRCode from 'qrcode'
import {
  Innertube,
  Log,
  Platform,
  UniversalCache,
  YTNodes,
  type OAuth2ClientID,
  type OAuth2Tokens,
  type Types
} from 'youtubei.js'
import {
  buildPrefilledVerificationUrl,
  createInitialSignInState,
  mapOAuthErrorCode,
  reduceSignInState,
  type SignInEvent
} from '@shared/authStateMachine'
import { extractText, pickBestThumbnailUrl } from '@shared/feedMapper'
import type {
  ChannelPageData,
  ChannelSortKind,
  ChannelTabKind,
  ChannelTabPage,
  HomeFeedResult,
  HomeFeedSection,
  MusicAlbumResult,
  MusicArtistPageData,
  MusicExploreResult,
  MusicHomeResult,
  MusicItem,
  MusicLibraryData,
  MusicPlaylistResult,
  MusicSearchResult,
  MusicSection,
  MusicTrackContext,
  PlayerLoadResult,
  PlayerReloadResult,
  PlaylistPageData,
  PlaylistSummary,
  SearchResultsData,
  SignInState,
  VideoCardItem
} from '@shared/types'
import { GUEST_PROFILE_ID, type TubioDatabase } from '../storage/database'
import {
  addVideoToUserPlaylist,
  createUserPlaylist,
  fetchChannelPage,
  fetchChannelTab,
  fetchHistoryVideos,
  fetchHomeFeedSections,
  fetchPlaylistDetail,
  fetchSubscriptionsSections,
  fetchTopicShelves,
  fetchUserPlaylists,
  removeVideoFromUserPlaylist,
  searchYouTubeContent,
  toggleChannelSubscribe
} from './browseService'
import {
  fetchMusicAlbum,
  fetchMusicArtist,
  fetchMusicExplore,
  fetchMusicHome,
  fetchMusicMoodCategory,
  fetchMusicPlaylist,
  fetchMusicRadioQueue,
  loadMusicTrackContext,
  resolveMusicVideoCounterpart,
  searchMusicContent,
  searchMusicDetailed
} from './musicService'
import {
  fetchMusicLibrary,
  fetchPersonalMusicSections,
  rateMusicTrackOnYouTube
} from './musicPersonal'
import {
  fetchPlayerVideoData,
  prefetchPlayerVideoData,
  reloadPlayerVideoData
} from './playerLoader'

Log.setLevel(Log.Level.NONE)

Platform.shim.eval = async (
  data: Types.BuildScriptResult,
  env: Record<string, Types.VMPrimative>
) => {
  const sandbox: Record<string, unknown> = {
    ...env,
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent
  }
  return vm.runInNewContext(`(function() {\n${data.output}\n})()`, sandbox, {
    timeout: 2000
  }) as Record<string, unknown>
}

interface TokenEndpointResponse {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  token_type?: string
  scope?: string
  error?: string
  error_description?: string
}

export class InnertubeManager {
  private readonly db: TubioDatabase
  private readonly cacheDir: string
  private readonly onSignInState: (state: SignInState) => void
  private readonly sessions = new Map<string, Innertube>()
  private signInState: SignInState = createInitialSignInState()
  private activeSignInAbort: AbortController | null = null

  constructor(options: {
    db: TubioDatabase
    cacheDir: string
    onSignInState: (state: SignInState) => void
  }) {
    this.db = options.db
    this.cacheDir = options.cacheDir
    this.onSignInState = options.onSignInState
  }

  getSignInState(): SignInState {
    return this.signInState
  }

  private dispatchSignIn(event: SignInEvent): SignInState {
    this.signInState = reduceSignInState(this.signInState, event)
    this.onSignInState(this.signInState)
    return this.signInState
  }

  private async createClient(): Promise<Innertube> {
    return Innertube.create({
      cache: new UniversalCache(true, this.cacheDir),
      retrieve_innertube_config: true
    })
  }

  async startSignIn(): Promise<SignInState> {
    this.cancelPolling()
    this.dispatchSignIn({ type: 'REQUEST_STARTED' })

    const abort = new AbortController()
    this.activeSignInAbort = abort

    try {
      const innertube = await this.createClient()
      if (abort.signal.aborted) return this.signInState

      const clientId = await innertube.session.oauth.getClientID()
      if (abort.signal.aborted) return this.signInState
      innertube.session.oauth.client_id = clientId

      const deviceAndUser = await innertube.session.oauth.getDeviceAndUserCode()
      if (abort.signal.aborted) return this.signInState

      const prefilledUrl = buildPrefilledVerificationUrl(
        deviceAndUser.verification_url,
        deviceAndUser.user_code
      )

      clipboard.writeText(deviceAndUser.user_code)
      if (process.env['TUBIO_DISABLE_AUTO_OPEN'] !== '1') {
        void shell.openExternal(prefilledUrl)
      }

      const qrDataUrl = await QRCode.toDataURL(prefilledUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0B0B0D', light: '#FFFFFF' }
      })
      if (abort.signal.aborted) return this.signInState

      this.dispatchSignIn({
        type: 'CODE_RECEIVED',
        payload: {
          userCode: deviceAndUser.user_code,
          verificationUrl: deviceAndUser.verification_url,
          prefilledUrl,
          qrDataUrl,
          expiresAt: Date.now() + deviceAndUser.expires_in * 1000,
          intervalSeconds: deviceAndUser.interval || 5
        }
      })

      void this.pollForToken({
        innertube,
        clientId,
        deviceCode: deviceAndUser.device_code,
        initialIntervalSeconds: deviceAndUser.interval || 5,
        expiresAt: Date.now() + deviceAndUser.expires_in * 1000,
        signal: abort.signal
      })

      return this.signInState
    } catch (error) {
      if (abort.signal.aborted) return this.signInState
      const message =
        error instanceof Error ? error.message : 'Unable to start Google sign-in.'
      return this.dispatchSignIn({
        type: 'FAILED',
        code: 'network_error',
        message
      })
    }
  }

  cancelSignIn(): SignInState {
    this.cancelPolling()
    return this.dispatchSignIn({ type: 'CANCELLED' })
  }

  private cancelPolling(): void {
    if (this.activeSignInAbort) {
      this.activeSignInAbort.abort()
      this.activeSignInAbort = null
    }
  }

  private async pollForToken(params: {
    innertube: Innertube
    clientId: OAuth2ClientID
    deviceCode: string
    initialIntervalSeconds: number
    expiresAt: number
    signal: AbortSignal
  }): Promise<void> {
    let intervalMs = Math.max(params.initialIntervalSeconds, 3) * 1000
    const tokenUrl = params.innertube.session.oauth.AUTH_SERVER_TOKEN_URL

    while (!params.signal.aborted) {
      await delayWithAbort(intervalMs, params.signal)
      if (params.signal.aborted) return

      if (Date.now() > params.expiresAt) {
        this.dispatchSignIn({
          type: 'FAILED',
          code: 'expired_token',
          message: 'That sign-in code expired. Try again to get a fresh one.'
        })
        return
      }

      let data: TokenEndpointResponse
      try {
        const res = await params.innertube.session.http.fetch_function(tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: params.clientId.client_id,
            client_secret: params.clientId.client_secret,
            code: params.deviceCode,
            grant_type: 'http://oauth.net/grant_type/device/1.0'
          })
        })
        data = (await res.json()) as TokenEndpointResponse
      } catch {
        continue
      }

      if (params.signal.aborted) return

      if (data.error) {
        if (data.error === 'authorization_pending') continue
        if (data.error === 'slow_down') {
          intervalMs += 5000
          continue
        }
        this.dispatchSignIn({
          type: 'FAILED',
          code: mapOAuthErrorCode(data.error),
          message:
            data.error === 'access_denied'
              ? 'Sign-in was declined in your browser.'
              : data.error === 'expired_token'
                ? 'That sign-in code expired. Try again to get a fresh one.'
                : data.error_description || 'Google returned an unexpected sign-in error.'
        })
        return
      }

      if (!data.access_token || !data.refresh_token) {
        this.dispatchSignIn({
          type: 'FAILED',
          code: 'unknown',
          message: 'Google did not return a refreshable session token.'
        })
        return
      }

      this.dispatchSignIn({ type: 'COMPLETING' })

      try {
        const tokenInput: OAuth2Tokens = {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_in: data.expires_in ?? 3600,
          expiry_date: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
          scope: data.scope,
          token_type: data.token_type,
          client: params.clientId
        }
        await params.innertube.session.signIn(tokenInput)

        const identity = await this.fetchAccountIdentity(params.innertube)
        const profile = this.db.upsertGoogleProfile(identity)

        const activeTokens = params.innertube.session.oauth.oauth2_tokens ?? tokenInput
        this.db.saveEncryptedTokens(profile.id, JSON.stringify(activeTokens))
        this.db.touchProfile(profile.id)

        this.attachCredentialRefreshListener(params.innertube, profile.id)
        this.sessions.set(profile.id, params.innertube)
        this.activeSignInAbort = null

        this.dispatchSignIn({ type: 'AUTHENTICATED', profile })
        return
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Signed in, but failed to save your profile.'
        this.dispatchSignIn({
          type: 'FAILED',
          code: message.toLowerCase().includes('secure storage')
            ? 'storage_unavailable'
            : 'unknown',
          message
        })
        return
      }
    }
  }

  private async fetchAccountIdentity(innertube: Innertube): Promise<{
    id: string
    name: string
    handle: string | null
    avatarUrl: string | null
  }> {
    try {
      const info = await innertube.account.getInfo()
      for (const item of info.contents?.contents ?? []) {
        if (item.is(YTNodes.AccountItem)) {
          const name = extractText(item.account_name) || 'Google Account'
          const handle = extractText(item.channel_handle) || null
          const avatarUrl = pickBestThumbnailUrl(item.account_photo)
          const seed = handle || name
          const id = `google_${createHash('sha256').update(seed).digest('hex').slice(0, 16)}`
          return { id, name, handle, avatarUrl }
        }
      }
    } catch {
      // Fallback below
    }
    const fallbackId = `google_${createHash('sha256').update(String(Date.now())).digest('hex').slice(0, 16)}`
    return { id: fallbackId, name: 'YouTube Account', handle: null, avatarUrl: null }
  }

  private attachCredentialRefreshListener(innertube: Innertube, profileId: string): void {
    innertube.session.on('update-credentials', ({ credentials }) => {
      if (!credentials) return
      try {
        this.db.saveEncryptedTokens(profileId, JSON.stringify(credentials))
      } catch {
        // Ignore persistence errors during background refresh
      }
    })
  }

  async getClientForProfile(profileId: string): Promise<Innertube> {
    const cached = this.sessions.get(profileId)
    if (cached) return cached

    const profile = this.db.getProfile(profileId)
    const innertube = await this.createClient()

    if (profile && profile.kind === 'google') {
      const rawTokens = this.db.loadEncryptedTokens(profile.id)
      if (!rawTokens) {
        throw new Error('Stored credentials for this profile were not found. Please sign in again.')
      }
      const parsedTokens = JSON.parse(rawTokens) as OAuth2Tokens
      this.attachCredentialRefreshListener(innertube, profile.id)
      await innertube.session.signIn(parsedTokens)
      if (innertube.session.oauth.oauth2_tokens) {
        this.db.saveEncryptedTokens(
          profile.id,
          JSON.stringify(innertube.session.oauth.oauth2_tokens)
        )
      }
    }

    this.sessions.set(profileId, innertube)
    return innertube
  }

  async removeProfile(profileId: string): Promise<void> {
    if (profileId === GUEST_PROFILE_ID) return
    try {
      const client = this.sessions.get(profileId) ?? (await this.getClientForProfile(profileId))
      if (client.session.logged_in) {
        await client.session.signOut()
      }
    } catch {
      // Proceed with local cleanup even offline
    }
    this.sessions.delete(profileId)
    this.db.deleteProfile(profileId)
  }

  async getPublicClient(): Promise<Innertube> {
    return this.getClientForProfile(GUEST_PROFILE_ID)
  }

  async prefetchVideo(profileId: string, videoId: string): Promise<void> {
    const publicClient = await this.getPublicClient()
    const resume = this.db.getWatchPosition(profileId, videoId)
    const sb = this.db.getSettings().sponsorBlockEnabled
    await prefetchPlayerVideoData(publicClient, profileId, videoId, resume, sb)
  }

  async loadPlayerVideo(profileId: string, videoId: string): Promise<PlayerLoadResult> {
    const publicClient = await this.getPublicClient()
    const resume = this.db.getWatchPosition(profileId, videoId)
    const sb = this.db.getSettings().sponsorBlockEnabled
    try {
      return await prefetchPlayerVideoData(publicClient, profileId, videoId, resume, sb)
    } catch {
      const profileClient = await this.getClientForProfile(profileId)
      return fetchPlayerVideoData(profileClient, videoId, resume, sb)
    }
  }

  async reloadPlayerVideo(
    _profileId: string,
    videoId: string,
    reloadPlaybackContext: unknown
  ): Promise<PlayerReloadResult> {
    const publicClient = await this.getPublicClient()
    return reloadPlayerVideoData(publicClient, videoId, reloadPlaybackContext)
  }

  async getHomeFeed(profileId: string): Promise<HomeFeedResult> {
    const profile = this.db.getProfile(profileId)
    const [innertube, guestClient] = await Promise.all([
      this.getClientForProfile(profileId),
      this.getPublicClient()
    ])
    return fetchHomeFeedSections(innertube, profile?.kind === 'google', guestClient)
  }

  async getSubscriptionsFeed(profileId: string): Promise<HomeFeedSection[]> {
    const innertube = await this.getClientForProfile(profileId)
    return fetchSubscriptionsSections(innertube)
  }

  async getHistoryFeed(profileId: string): Promise<VideoCardItem[]> {
    const innertube = await this.getClientForProfile(profileId)
    const remote = await fetchHistoryVideos(innertube).catch(() => [])
    if (remote.length > 0) return remote
    return this.db.listContinueWatching(profileId, 40).map((w) => ({
      id: w.videoId,
      title: w.title,
      channelName: w.channelName,
      publishedText: null,
      thumbnailUrl: w.thumbnailUrl,
      progressFraction: w.durationSeconds > 0 ? w.positionSeconds / w.durationSeconds : 0
    }))
  }

  async getPlaylists(profileId: string): Promise<PlaylistSummary[]> {
    const innertube = await this.getClientForProfile(profileId)
    return fetchUserPlaylists(innertube)
  }

  async getPlaylistDetail(profileId: string, playlistId: string): Promise<PlaylistPageData> {
    const innertube = await this.getClientForProfile(profileId)
    try {
      return await fetchPlaylistDetail(innertube, playlistId)
    } catch {
      const guestClient = await this.getPublicClient()
      return fetchPlaylistDetail(guestClient, playlistId)
    }
  }

  async createPlaylist(
    profileId: string,
    req: {
      title: string
      videoIds?: string[]
      privacy?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
    }
  ): Promise<PlaylistSummary> {
    const innertube = await this.getClientForProfile(profileId)
    return createUserPlaylist(innertube, req)
  }

  async addVideoToPlaylist(profileId: string, playlistId: string, videoId: string): Promise<void> {
    const innertube = await this.getClientForProfile(profileId)
    await addVideoToUserPlaylist(innertube, playlistId, videoId)
  }

  async removeVideoFromPlaylist(
    profileId: string,
    playlistId: string,
    videoId: string
  ): Promise<void> {
    const innertube = await this.getClientForProfile(profileId)
    await removeVideoFromUserPlaylist(innertube, playlistId, videoId)
  }

  async getChannelPage(profileId: string, channelId: string): Promise<ChannelPageData> {
    const innertube = await this.getClientForProfile(profileId)
    const guestClient = await this.getPublicClient()
    return fetchChannelPage(
      guestClient,
      channelId,
      innertube.session.logged_in ? innertube : undefined
    )
  }

  async getChannelTab(
    _profileId: string,
    req: {
      channelId: string
      tab: ChannelTabKind
      sort?: ChannelSortKind
      continuationToken?: string | null
    }
  ): Promise<ChannelTabPage> {
    const guestClient = await this.getPublicClient()
    return fetchChannelTab(guestClient, req)
  }

  async toggleSubscribe(
    profileId: string,
    channelId: string,
    subscribe: boolean
  ): Promise<boolean> {
    const innertube = await this.getClientForProfile(profileId)
    return toggleChannelSubscribe(innertube, channelId, subscribe)
  }

  async getTopicFeed(
    _profileId: string,
    topic: 'live' | 'gaming' | 'news' | 'sports'
  ): Promise<HomeFeedSection[]> {
    const guestClient = await this.getPublicClient()
    const map: Record<typeof topic, { browseId: string; title: string }> = {
      live: { browseId: 'FEtopics_live', title: 'Live' },
      gaming: { browseId: 'FEtopics_gaming', title: 'Gaming' },
      news: { browseId: 'FEtopics_news', title: 'News' },
      sports: { browseId: 'FEtopics_sports', title: 'Sports' }
    }
    return fetchTopicShelves(guestClient, [map[topic]])
  }

  async searchYouTube(_profileId: string, query: string): Promise<SearchResultsData> {
    const guestClient = await this.getPublicClient()
    return searchYouTubeContent(guestClient, query)
  }

  async getSearchSuggestions(_profileId: string, query: string): Promise<string[]> {
    if (!query.trim()) return []
    const guestClient = await this.getPublicClient()
    return guestClient.getSearchSuggestions(query)
  }

  async getMusicHome(profileId?: string): Promise<MusicHomeResult> {
    const signedIn = Boolean(profileId && profileId !== GUEST_PROFILE_ID)
    const [personal, general] = await Promise.all([
      signedIn && profileId
        ? this.getClientForProfile(profileId)
            .then(fetchPersonalMusicSections)
            .catch(() => [])
        : Promise.resolve([]),
      this.getPublicClient().then(fetchMusicHome)
    ])
    const sections = [...personal, ...general.sections]
    const quickPickIds = new Set<string>()
    const quickPicks = sections
      .flatMap((s) => s.items)
      .filter((i) => (i.kind === 'song' || i.kind === 'video') && !quickPickIds.has(i.id) && quickPickIds.add(i.id))
      .slice(0, 12)
    return { sections, quickPicks, fetchedAt: Date.now() }
  }

  async getMusicExplore(): Promise<MusicExploreResult> {
    const guestClient = await this.getPublicClient()
    return fetchMusicExplore(guestClient)
  }

  async getMusicMoodCategory(
    _profileId: string,
    req: { browseId: string; params: string; title: string }
  ): Promise<MusicPlaylistResult> {
    const guestClient = await this.getPublicClient()
    return fetchMusicMoodCategory(guestClient, req)
  }

  async searchMusic(_profileId: string, query: string): Promise<MusicSection[]> {
    const guestClient = await this.getPublicClient()
    return searchMusicContent(guestClient, query)
  }

  async searchMusicDetailed(_profileId: string, query: string): Promise<MusicSearchResult> {
    const guestClient = await this.getPublicClient()
    return searchMusicDetailed(guestClient, query)
  }

  async getMusicPlaylist(_profileId: string, playlistId: string): Promise<MusicPlaylistResult> {
    const guestClient = await this.getPublicClient()
    return fetchMusicPlaylist(guestClient, playlistId)
  }

  async getMusicAlbum(_profileId: string, albumId: string): Promise<MusicAlbumResult> {
    const guestClient = await this.getPublicClient()
    return fetchMusicAlbum(guestClient, albumId)
  }

  async getMusicArtist(profileId: string, artistId: string): Promise<MusicArtistPageData> {
    const signedClient = await this.getClientForProfile(profileId)
    const guestClient = await this.getPublicClient()
    return fetchMusicArtist(
      guestClient,
      artistId,
      signedClient.session.logged_in ? signedClient : undefined
    )
  }

  async getMusicRadio(_profileId: string, videoId: string): Promise<MusicItem[]> {
    const guestClient = await this.getPublicClient()
    return fetchMusicRadioQueue(guestClient, videoId)
  }

  async getMusicLibrary(profileId: string): Promise<MusicLibraryData> {
    const signedClient = await this.getClientForProfile(profileId)
    const localRecents = this.db.getRecentMusicPlays(profileId)
    return fetchMusicLibrary(signedClient, localRecents)
  }

  async rateMusicTrack(
    profileId: string,
    videoId: string,
    rating: 'like' | 'dislike' | 'none'
  ): Promise<void> {
    const signedClient = await this.getClientForProfile(profileId)
    await rateMusicTrackOnYouTube(signedClient, videoId, rating)
  }

  async loadMusicTrack(_profileId: string, track: MusicItem): Promise<MusicTrackContext> {
    const guestClient = await this.getPublicClient()
    return loadMusicTrackContext(guestClient, track)
  }

  async resolveMusicVideo(
    _profileId: string,
    title: string,
    artist: string,
    currentId: string
  ): Promise<string> {
    const guestClient = await this.getPublicClient()
    return resolveMusicVideoCounterpart(guestClient, title, artist, currentId)
  }
}

function delayWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
