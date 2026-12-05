import Database from 'better-sqlite3'
import type {
  AppSettings,
  DownloadJob,
  DownloadStatus,
  Profile,
  ProfileKind,
  StartDownloadRequest,
  WatchProgressItem
} from '@shared/types'
import type { TokenCipher } from './tokenCipher'

export const GUEST_PROFILE_ID = 'guest'

const AVATAR_PALETTE = [
  '#C7D7F5',
  '#F5D2C7',
  '#C8EBD2',
  '#F4E7B6',
  '#DEC9F4',
  '#C3ECEA'
] as const

interface ProfileRow {
  id: string
  kind: ProfileKind
  name: string
  handle: string | null
  avatar_url: string | null
  avatar_color: string
  created_at: number
  last_used_at: number
}

interface WatchProgressRow {
  video_id: string
  title: string
  channel_name: string
  thumbnail_url: string
  position_seconds: number
  duration_seconds: number
  updated_at: number
}

interface DownloadRow {
  id: string
  profile_id: string
  video_id: string
  title: string
  channel_name: string
  thumbnail_url: string
  kind: 'video' | 'audio'
  quality_label: string
  container: string
  output_path: string
  subtitle_paths_json: string
  status: DownloadStatus
  stage_text: string
  progress: number
  downloaded_bytes: number
  total_bytes: number
  error_message: string | null
  duration_seconds: number
  watch_position_seconds: number
  request_json: string
  created_at: number
  completed_at: number | null
}

export class TubioDatabase {
  private readonly db: Database.Database
  private readonly cipher: TokenCipher
  /** The old default (~/Downloads/Tubio). Settings still pointing there move to the in-app library. */
  private readonly legacyDownloadDir: string

  constructor(dbPath: string, cipher: TokenCipher, legacyDownloadDir = '') {
    this.db = new Database(dbPath)
    this.cipher = cipher
    this.legacyDownloadDir = legacyDownloadDir
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.migrate()
    this.ensureGuestProfile()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('google', 'guest')),
        name TEXT NOT NULL,
        handle TEXT,
        avatar_url TEXT,
        avatar_color TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profile_tokens (
        profile_id TEXT PRIMARY KEY,
        encrypted_blob BLOB NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS watch_progress (
        profile_id TEXT NOT NULL,
        video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        channel_name TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL,
        position_seconds REAL NOT NULL DEFAULT 0,
        duration_seconds REAL NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (profile_id, video_id),
        FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS downloads (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        channel_name TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')),
        quality_label TEXT NOT NULL,
        container TEXT NOT NULL,
        output_path TEXT NOT NULL,
        subtitle_paths_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL,
        stage_text TEXT NOT NULL,
        progress REAL NOT NULL DEFAULT 0,
        downloaded_bytes INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        duration_seconds REAL NOT NULL DEFAULT 0,
        watch_position_seconds REAL NOT NULL DEFAULT 0,
        request_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );
    `)
  }

  private ensureGuestProfile(): void {
    if (this.getProfile(GUEST_PROFILE_ID)) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO profiles (id, kind, name, handle, avatar_url, avatar_color, created_at, last_used_at)
         VALUES (?, 'guest', 'Guest', NULL, NULL, '#383A42', ?, ?)`
      )
      .run(GUEST_PROFILE_ID, now, now)
  }

  listProfiles(): Profile[] {
    const rows = this.db
      .prepare(
        `SELECT id, kind, name, handle, avatar_url, avatar_color, created_at, last_used_at
         FROM profiles
         ORDER BY CASE WHEN kind = 'google' THEN 0 ELSE 1 END, last_used_at DESC, created_at ASC`
      )
      .all() as ProfileRow[]
    return rows.map(mapProfileRow)
  }

  getProfile(profileId: string): Profile | null {
    const row = this.db
      .prepare(
        `SELECT id, kind, name, handle, avatar_url, avatar_color, created_at, last_used_at
         FROM profiles WHERE id = ?`
      )
      .get(profileId) as ProfileRow | undefined
    return row ? mapProfileRow(row) : null
  }

  upsertGoogleProfile(input: {
    id: string
    name: string
    handle: string | null
    avatarUrl: string | null
  }): Profile {
    const existing = this.getProfile(input.id)
    const now = Date.now()
    const googleCount = (
      this.db.prepare(`SELECT COUNT(*) AS count FROM profiles WHERE kind = 'google'`).get() as {
        count: number
      }
    ).count
    const avatarColor =
      existing?.avatarColor ?? AVATAR_PALETTE[googleCount % AVATAR_PALETTE.length] ?? '#C7D7F5'

    if (existing) {
      this.db
        .prepare(
          `UPDATE profiles SET name = ?, handle = ?, avatar_url = ?, last_used_at = ? WHERE id = ?`
        )
        .run(input.name, input.handle, input.avatarUrl, now, input.id)
    } else {
      this.db
        .prepare(
          `INSERT INTO profiles (id, kind, name, handle, avatar_url, avatar_color, created_at, last_used_at)
           VALUES (?, 'google', ?, ?, ?, ?, ?, ?)`
        )
        .run(input.id, input.name, input.handle, input.avatarUrl, avatarColor, now, now)
    }

    const updated = this.getProfile(input.id)
    if (!updated) throw new Error(`Failed to load persisted profile ${input.id}`)
    return updated
  }

  touchProfile(profileId: string): Profile {
    const now = Date.now()
    this.db.prepare(`UPDATE profiles SET last_used_at = ? WHERE id = ?`).run(now, profileId)
    this.setAppState('active_profile_id', profileId)
    const profile = this.getProfile(profileId)
    if (!profile) throw new Error(`Profile not found: ${profileId}`)
    return profile
  }

  deleteProfile(profileId: string): void {
    if (profileId === GUEST_PROFILE_ID) {
      throw new Error('Cannot delete the built-in Guest profile')
    }
    this.db.prepare(`DELETE FROM profile_tokens WHERE profile_id = ?`).run(profileId)
    this.db.prepare(`DELETE FROM profiles WHERE id = ?`).run(profileId)
    if (this.getAppState('active_profile_id') === profileId) {
      this.setAppState('active_profile_id', GUEST_PROFILE_ID)
    }
  }

  saveEncryptedTokens(profileId: string, tokensJson: string): void {
    const encrypted = this.cipher.encrypt(tokensJson)
    this.db
      .prepare(
        `INSERT INTO profile_tokens (profile_id, encrypted_blob, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET
           encrypted_blob = excluded.encrypted_blob,
           updated_at = excluded.updated_at`
      )
      .run(profileId, encrypted, Date.now())
  }

  loadEncryptedTokens(profileId: string): string | null {
    const row = this.db
      .prepare(`SELECT encrypted_blob FROM profile_tokens WHERE profile_id = ?`)
      .get(profileId) as { encrypted_blob: Buffer } | undefined
    return row ? this.cipher.decrypt(row.encrypted_blob) : null
  }

  getAppState(key: string): string | null {
    const row = this.db.prepare(`SELECT value FROM app_state WHERE key = ?`).get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  setAppState(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_state (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, value)
  }

  getSettings(): AppSettings {
    const defaults: AppSettings = {
      navStyle: 'sidebar',
      locale: 'en',
      cardSize: 'comfortable',
      defaultQuality: '1080p',
      codecPreference: 'auto',
      defaultSpeed: 1,
      sponsorBlockEnabled: true,
      tvMode: false,
      downloadFolder: '',
      defaultDownloadQuality: '1080p',
      askDownloadQuality: true,
      defaultAudioFormat: 'm4a',
      parallelDownloads: 2,
      chunksPerFile: 4,
      filenamePattern: '{title}'
    }
    const raw = this.getAppState('settings_json')
    if (!raw) return defaults
    try {
      const merged = { ...defaults, ...(JSON.parse(raw) as Partial<AppSettings>) }
      if (this.legacyDownloadDir && merged.downloadFolder === this.legacyDownloadDir) {
        merged.downloadFolder = ''
      }
      return merged
    } catch {
      return defaults
    }
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.getSettings(), ...patch }
    this.setAppState('settings_json', JSON.stringify(next))
    return next
  }

  saveWatchProgress(input: {
    profileId: string
    videoId: string
    title: string
    channelName: string
    thumbnailUrl: string
    positionSeconds: number
    durationSeconds: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO watch_progress (
           profile_id, video_id, title, channel_name, thumbnail_url,
           position_seconds, duration_seconds, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, video_id) DO UPDATE SET
           title = excluded.title,
           channel_name = excluded.channel_name,
           thumbnail_url = excluded.thumbnail_url,
           position_seconds = excluded.position_seconds,
           duration_seconds = excluded.duration_seconds,
           updated_at = excluded.updated_at`
      )
      .run(
        input.profileId,
        input.videoId,
        input.title,
        input.channelName,
        input.thumbnailUrl,
        input.positionSeconds,
        input.durationSeconds,
        Date.now()
      )
  }

  getWatchPosition(profileId: string, videoId: string): number {
    const row = this.db
      .prepare(
        `SELECT position_seconds, duration_seconds FROM watch_progress
         WHERE profile_id = ? AND video_id = ?`
      )
      .get(profileId, videoId) as { position_seconds: number; duration_seconds: number } | undefined
    if (!row) return 0
    if (row.duration_seconds > 0 && row.position_seconds / row.duration_seconds > 0.95) {
      return 0
    }
    return row.position_seconds
  }

  listContinueWatching(profileId: string, limit = 20): WatchProgressItem[] {
    const rows = this.db
      .prepare(
        `SELECT video_id, title, channel_name, thumbnail_url,
                position_seconds, duration_seconds, updated_at
         FROM watch_progress
         WHERE profile_id = ?
         ORDER BY updated_at DESC
         LIMIT ?`
      )
      .all(profileId, limit) as WatchProgressRow[]
    return rows.map((r) => ({
      videoId: r.video_id,
      title: r.title,
      channelName: r.channel_name,
      thumbnailUrl: r.thumbnail_url,
      positionSeconds: r.position_seconds,
      durationSeconds: r.duration_seconds,
      updatedAt: r.updated_at
    }))
  }

  insertDownload(job: DownloadJob, request: StartDownloadRequest): void {
    this.db
      .prepare(
        `INSERT INTO downloads (
           id, profile_id, video_id, title, channel_name, thumbnail_url,
           kind, quality_label, container, output_path, subtitle_paths_json,
           status, stage_text, progress, downloaded_bytes, total_bytes,
           error_message, duration_seconds, watch_position_seconds, request_json,
           created_at, completed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        job.id,
        job.profileId,
        job.videoId,
        job.title,
        job.channelName,
        job.thumbnailUrl,
        job.kind,
        job.qualityLabel,
        job.container,
        job.outputPath,
        JSON.stringify(job.subtitlePaths),
        job.status,
        job.stageText,
        job.progress,
        job.downloadedBytes,
        job.totalBytes,
        job.errorMessage,
        job.durationSeconds,
        job.watchPositionSeconds,
        JSON.stringify(request),
        job.createdAt,
        job.completedAt
      )
  }

  updateDownload(
    id: string,
    patch: Partial<{
      status: DownloadStatus
      stageText: string
      progress: number
      downloadedBytes: number
      totalBytes: number
      errorMessage: string | null
      subtitlePaths: string[]
      completedAt: number | null
    }>
  ): void {
    const existing = this.getDownloadRow(id)
    if (!existing) return
    this.db
      .prepare(
        `UPDATE downloads SET
           status = ?,
           stage_text = ?,
           progress = ?,
           downloaded_bytes = ?,
           total_bytes = ?,
           error_message = ?,
           subtitle_paths_json = ?,
           completed_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status ?? existing.status,
        patch.stageText ?? existing.stage_text,
        patch.progress ?? existing.progress,
        patch.downloadedBytes ?? existing.downloaded_bytes,
        patch.totalBytes ?? existing.total_bytes,
        patch.errorMessage !== undefined ? patch.errorMessage : existing.error_message,
        patch.subtitlePaths ? JSON.stringify(patch.subtitlePaths) : existing.subtitle_paths_json,
        patch.completedAt !== undefined ? patch.completedAt : existing.completed_at,
        id
      )
  }

  listDownloads(profileId?: string): DownloadJob[] {
    const rows = (
      profileId
        ? this.db
            .prepare(`SELECT * FROM downloads WHERE profile_id = ? ORDER BY created_at DESC`)
            .all(profileId)
        : this.db.prepare(`SELECT * FROM downloads ORDER BY created_at DESC`).all()
    ) as DownloadRow[]
    return rows.map((row) => mapDownloadRow(row, this.getWatchPosition(row.profile_id, row.video_id)))
  }

  getDownloadRequest(id: string): { job: DownloadJob; request: StartDownloadRequest } | null {
    const row = this.getDownloadRow(id)
    if (!row) return null
    return {
      job: mapDownloadRow(row, this.getWatchPosition(row.profile_id, row.video_id)),
      request: JSON.parse(row.request_json) as StartDownloadRequest
    }
  }

  deleteDownload(id: string): void {
    this.db.prepare(`DELETE FROM downloads WHERE id = ?`).run(id)
  }

  private getDownloadRow(id: string): DownloadRow | undefined {
    return this.db.prepare(`SELECT * FROM downloads WHERE id = ?`).get(id) as
      | DownloadRow
      | undefined
  }

  close(): void {
    this.db.close()
  }
}

function mapProfileRow(row: ProfileRow): Profile {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    handle: row.handle,
    avatarUrl: row.avatar_url,
    avatarColor: row.avatar_color,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at
  }
}

function mapDownloadRow(row: DownloadRow, watchPositionSeconds: number): DownloadJob {
  let subtitlePaths: string[]
  try {
    subtitlePaths = JSON.parse(row.subtitle_paths_json) as string[]
  } catch {
    subtitlePaths = []
  }
  return {
    id: row.id,
    profileId: row.profile_id,
    videoId: row.video_id,
    title: row.title,
    channelName: row.channel_name,
    thumbnailUrl: row.thumbnail_url,
    kind: row.kind,
    qualityLabel: row.quality_label,
    container: row.container,
    outputPath: row.output_path,
    subtitlePaths,
    status: row.status,
    stageText: row.stage_text,
    progress: row.progress,
    downloadedBytes: row.downloaded_bytes,
    totalBytes: row.total_bytes,
    speedBytesPerSec: 0,
    errorMessage: row.error_message,
    durationSeconds: row.duration_seconds,
    watchPositionSeconds,
    createdAt: row.created_at,
    completedAt: row.completed_at
  }
}
