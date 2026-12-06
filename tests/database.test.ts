import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { GUEST_PROFILE_ID, TubioDatabase } from '../src/main/storage/database'
import type { TokenCipher } from '../src/main/storage/tokenCipher'

const tempDirs: string[] = []

function createTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tubio-test-'))
  tempDirs.push(dir)
  return join(dir, 'tubio.db')
}

function createMockCipher(): TokenCipher {
  return {
    isAvailable: () => true,
    encrypt: (plaintext) => Buffer.from(plaintext.split('').reverse().join(''), 'utf8'),
    decrypt: (ciphertext) => ciphertext.toString('utf8').split('').reverse().join('')
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('TubioDatabase', () => {
  it('seeds a Guest profile by default and prevents deleting it', () => {
    const db = new TubioDatabase(createTempDbPath(), createMockCipher())
    const profiles = db.listProfiles()

    expect(profiles).toHaveLength(1)
    expect(profiles[0]?.id).toBe(GUEST_PROFILE_ID)
    expect(profiles[0]?.kind).toBe('guest')
    expect(() => db.deleteProfile(GUEST_PROFILE_ID)).toThrow()
    db.close()
  })

  it('upserts Google profiles and encrypts tokens without plaintext storage', () => {
    const dbPath = createTempDbPath()
    const db = new TubioDatabase(dbPath, createMockCipher())

    const profile = db.upsertGoogleProfile({
      id: 'google_abc',
      name: 'Taylor Swift',
      handle: '@taylor',
      avatarUrl: 'https://yt3.ggpht.com/a.jpg'
    })
    expect(profile.kind).toBe('google')
    expect(profile.name).toBe('Taylor Swift')

    const secretPayload = JSON.stringify({
      access_token: 'secret-access-123',
      refresh_token: 'secret-refresh-456'
    })
    db.saveEncryptedTokens(profile.id, secretPayload)

    // Verify raw SQLite blob does NOT contain plaintext tokens
    const rawInspector = new Database(dbPath, { readonly: true })
    const rawRow = rawInspector
      .prepare('SELECT encrypted_blob FROM profile_tokens WHERE profile_id = ?')
      .get(profile.id) as { encrypted_blob: Buffer }
    expect(rawRow.encrypted_blob.toString('utf8')).not.toContain('secret-access-123')
    expect(rawRow.encrypted_blob.toString('utf8')).not.toContain('secret-refresh-456')
    rawInspector.close()

    expect(db.loadEncryptedTokens(profile.id)).toBe(secretPayload)

    db.deleteProfile(profile.id)
    expect(db.loadEncryptedTokens(profile.id)).toBeNull()
    expect(db.listProfiles().map((p) => p.id)).toEqual([GUEST_PROFILE_ID])
    db.close()
  })

  it('refuses to save tokens when secure storage is unavailable', () => {
    const unavailableCipher: TokenCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('OS secure storage is unavailable')
      },
      decrypt: () => {
        throw new Error('OS secure storage is unavailable')
      }
    }
    const db = new TubioDatabase(createTempDbPath(), unavailableCipher)
    const profile = db.upsertGoogleProfile({
      id: 'google_unavailable',
      name: 'User',
      handle: null,
      avatarUrl: null
    })

    expect(() => db.saveEncryptedTokens(profile.id, '{"access_token":"x"}')).toThrow(
      /secure storage/i
    )
    db.close()
  })

  it('keeps downloads inside the app by default and migrates the old Downloads/Tubio folder', () => {
    const db = new TubioDatabase(createTempDbPath(), createMockCipher(), '/Users/me/Downloads/Tubio')
    expect(db.getSettings().downloadFolder).toBe('')
    expect(db.getSettings().askDownloadQuality).toBe(true)

    db.updateSettings({ downloadFolder: '/Users/me/Downloads/Tubio' })
    expect(db.getSettings().downloadFolder).toBe('')

    db.updateSettings({ downloadFolder: '/Volumes/Media/Videos' })
    expect(db.getSettings().downloadFolder).toBe('/Volumes/Media/Videos')
    db.close()
  })

  it('tracks music play counts, recents, and top artist stats per profile', () => {
    const db = new TubioDatabase(createTempDbPath(), createMockCipher())
    const trackA = {
      id: 'trk_a',
      kind: 'song' as const,
      title: 'One More Time',
      subtitle: 'Daft Punk',
      artistName: 'Daft Punk',
      artistId: 'UCRr1xG_2WIDs18a6cIiCxeA',
      thumbnailUrl: 'https://i.ytimg.com/vi/trk_a/hqdefault.jpg',
      durationSeconds: 320
    }
    const trackB = {
      id: 'trk_b',
      kind: 'song' as const,
      title: 'Midnight City',
      subtitle: 'M83',
      artistName: 'M83',
      thumbnailUrl: 'https://i.ytimg.com/vi/trk_b/hqdefault.jpg',
      durationSeconds: 244
    }

    db.recordMusicPlay(GUEST_PROFILE_ID, trackA, 300)
    db.recordMusicPlay(GUEST_PROFILE_ID, trackB, 240)
    db.recordMusicPlay(GUEST_PROFILE_ID, trackA, 320)

    const stats = db.getMusicStats(GUEST_PROFILE_ID)
    expect(stats.totalPlays).toBe(3)
    expect(stats.totalSeconds).toBe(860)
    expect(stats.topSongs[0]?.track.id).toBe('trk_a')
    expect(stats.topSongs[0]?.playCount).toBe(2)
    expect(stats.topArtists[0]).toMatchObject({
      artistName: 'Daft Punk',
      artistId: 'UCRr1xG_2WIDs18a6cIiCxeA',
      playCount: 2
    })
    db.close()
  })
})
