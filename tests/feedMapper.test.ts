import { describe, expect, it } from 'vitest'
import {
  formatSubtitleLine,
  mapFeedNodeToCard,
  mapMusicNodeToItem,
  mapPlaylistSummary,
  mapTvTileToCard,
  parseLrcLyrics
} from '@shared/feedMapper'

describe('feedMapper', () => {
  it('maps LockupView video nodes without view counts', () => {
    const card = mapFeedNodeToCard({
      type: 'LockupView',
      content_id: 'dQw4w9WgXcQ',
      content_type: 'VIDEO',
      content_image: {
        image: [
          { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', width: 480, height: 360 },
          { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg', width: 1280, height: 720 }
        ]
      },
      metadata: {
        title: { text: 'Calm Night City Walk' },
        metadata: {
          metadata_rows: [
            { metadata_parts: [{ text: { text: 'Nomadic Ambience' } }] },
            {
              metadata_parts: [
                { text: { text: '240K views' } },
                { text: { text: '3 days ago' } }
              ]
            }
          ]
        }
      }
    })

    expect(card).toEqual({
      id: 'dQw4w9WgXcQ',
      title: 'Calm Night City Walk',
      channelName: 'Nomadic Ambience',
      channelId: null,
      publishedText: '3 days ago',
      description: null,
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
      heroThumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg'
    })
  })

  it('filters out Shorts and non-video lockups', () => {
    expect(
      mapFeedNodeToCard({
        type: 'ShortsLockupView',
        id: 'short1',
        title: { text: 'Short clip' }
      })
    ).toBeNull()

    expect(
      mapFeedNodeToCard({
        type: 'LockupView',
        content_id: 'PL123',
        content_type: 'PLAYLIST',
        metadata: { title: { text: 'Mix Playlist' }, metadata: null }
      })
    ).toBeNull()
  })

  it('maps TV tileRenderer nodes into plain cards without view counts', () => {
    const card = mapTvTileToCard({
      contentId: '18QtZs2ONfw',
      header: {
        tileHeaderRenderer: {
          thumbnail: {
            thumbnails: [{ url: '//i.ytimg.com/vi/18QtZs2ONfw/hqdefault.jpg', width: 320 }]
          }
        }
      },
      metadata: {
        tileMetadataRenderer: {
          title: { simpleText: 'Live at Velodrom Berlin' },
          lines: [
            { lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: 'Tokio Hotel' } } }] } },
            {
              lineRenderer: {
                items: [
                  { lineItemRenderer: { text: { simpleText: '95K views' } } },
                  { lineItemRenderer: { text: { simpleText: '4d ago' } } }
                ]
              }
            }
          ]
        }
      },
      onSelectCommand: { watchEndpoint: { videoId: '18QtZs2ONfw' } }
    })

    expect(card).toEqual({
      id: '18QtZs2ONfw',
      title: 'Live at Velodrom Berlin',
      channelName: 'Tokio Hotel',
      channelId: null,
      publishedText: '4d ago',
      description: null,
      thumbnailUrl: 'https://i.ytimg.com/vi/18QtZs2ONfw/hqdefault.jpg',
      heroThumbnailUrl: 'https://i.ytimg.com/vi/18QtZs2ONfw/maxresdefault.jpg'
    })
  })

  it('formats card subtitle lines cleanly', () => {
    expect(formatSubtitleLine('Channel Name', '4d ago')).toBe('Channel Name · 4d ago')
    expect(formatSubtitleLine('Channel Name', null)).toBe('Channel Name')
  })

  it('maps music track and playlist nodes accurately', () => {
    const song = mapMusicNodeToItem({
      id: 'song123',
      title: 'Midnight Signal',
      artists: [{ name: 'Stylo' }],
      thumbnails: [{ url: 'https://lh3.googleusercontent.com/cover=w544-h544', width: 544 }],
      duration: { seconds: 215 }
    })
    expect(song).toMatchObject({
      id: 'song123',
      kind: 'song',
      title: 'Midnight Signal',
      subtitle: 'Stylo',
      artistName: 'Stylo',
      thumbnailUrl: 'https://lh3.googleusercontent.com/cover=w544-h544',
      playlistId: null,
      durationSeconds: 215
    })

    const playlist = mapMusicNodeToItem({
      title: { text: 'Late Night Synth' },
      item_type: 'playlist',
      endpoint: { payload: { browseId: 'VLPL999' } },
      thumbnails: [{ url: 'https://lh3.googleusercontent.com/pl=w544-h544', width: 544 }]
    })
    expect(playlist).toMatchObject({
      id: 'VLPL999',
      kind: 'playlist',
      title: 'Late Night Synth',
      subtitle: 'YouTube Music',
      artistName: 'YouTube Music',
      thumbnailUrl: 'https://lh3.googleusercontent.com/pl=w544-h544',
      playlistId: 'VLPL999'
    })

    const summary = mapPlaylistSummary({
      content_id: 'PLabc',
      title: { text: 'Favorites' },
      author: { name: 'Abdo' },
      thumbnails: [{ url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg', width: 480 }]
    })
    expect(summary).toEqual({
      id: 'PLabc',
      title: 'Favorites',
      subtitle: 'Abdo',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg'
    })
  })

  it('parses timestamped LRC lyrics in sorted chronological order', () => {
    const raw = `
[ti:One More Time]
[01:05.50]Celebrate and dance so free
[00:12.34][00:45.00]One more time
`
    expect(parseLrcLyrics(raw)).toEqual([
      { timeMs: 12340, text: 'One more time' },
      { timeMs: 45000, text: 'One more time' },
      { timeMs: 65500, text: 'Celebrate and dance so free' }
    ])
  })
})
