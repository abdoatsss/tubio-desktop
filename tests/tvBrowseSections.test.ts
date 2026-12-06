import { describe, expect, it, vi } from 'vitest'

vi.mock('youtubei.js', () => ({}))

const {
  extractTvBrowseSections,
  extractTvBrowsePlaylists,
  extractTvPlaylistDetail,
  extractTvSubscribeState,
  toggleChannelSubscribe,
  createUserPlaylist,
  addVideoToUserPlaylist
} = await import('../src/main/youtube/browseService')
const { mapFeedNodeToCard, mapPlaylistSummary, mapShortNodeToCard, mapTvTileToPlaylist } =
  await import('../src/shared/feedMapper')
const { resolveMusicVideoCounterpart } = await import('../src/main/youtube/musicService')

const tile = (id: string): unknown => ({
  tileRenderer: {
    contentId: id,
    metadata: { tileMetadataRenderer: { title: { simpleText: `Video ${id}` }, lines: [] } },
    header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: `https://i/${id}.jpg`, width: 480, height: 360 }] } } }
  }
})

const shelf = (title: string | null, ids: string[]): unknown => ({
  shelfRenderer: {
    ...(title
      ? { headerRenderer: { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: { runs: [{ text: title }] } } } } } }
      : {}),
    content: { horizontalListRenderer: { items: ids.map(tile) } }
  }
})

describe('extractTvBrowseSections', () => {
  it('reads the tabbed Subscriptions layout and merges untitled shelves', () => {
    const raw = {
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              sections: [
                {
                  tvSecondaryNavSectionRenderer: {
                    tabs: [
                      {
                        tabRenderer: {
                          selected: true,
                          content: {
                            tvSurfaceContentRenderer: {
                              content: {
                                sectionListRenderer: {
                                  contents: [shelf('Most relevant', ['a', 'b']), shelf(null, ['c', 'a']), shelf('Shorts', ['s1'])]
                                }
                              }
                            }
                          }
                        }
                      },
                      { tabRenderer: {} }
                    ]
                  }
                }
              ]
            }
          }
        }
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sections = extractTvBrowseSections(raw as any, 'Latest Uploads')
    expect(sections.map((s) => [s.title, s.items.map((i) => i.id)])).toEqual([
      ['Most relevant', ['a', 'b', 'c']],
      ['Shorts', ['s1']]
    ])
  })
})

describe('extractTvBrowseSections (library grid)', () => {
  it('reads a bare grid inside the selected tab', () => {
    const raw = {
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              sections: [
                {
                  tvSecondaryNavSectionRenderer: {
                    tabs: [
                      {
                        tabRenderer: {
                          selected: true,
                          content: { tvSurfaceContentRenderer: { content: { gridRenderer: { items: [tile('x'), tile('y')] } } } }
                        }
                      }
                    ]
                  }
                }
              ]
            }
          }
        }
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sections = extractTvBrowseSections(raw as any, 'Listen again')
    expect(sections[0]?.title).toBe('Listen again')
    expect(sections[0]?.items.map((i) => i.id)).toEqual(['x', 'y'])
  })
})

describe('playlist mappers and TV playlist extraction', () => {
  it('maps youtubei.js LockupView playlist nodes and strips VL prefixes', () => {
    const lockup = {
      type: 'LockupView',
      content_id: 'PLabc123',
      content_type: 'PLAYLIST',
      content_image: {
        primary_thumbnail: {
          image: [{ url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg', width: 480, height: 360 }]
        }
      },
      metadata: {
        title: { text: 'Coding Jams' },
        metadata: {
          metadata_rows: [
            {
              metadata_parts: [
                { text: { text: 'Lofi Girl' } },
                { text: { text: 'Playlist' } },
                { text: { text: 'View full playlist' } }
              ]
            }
          ]
        }
      }
    }
    expect(mapPlaylistSummary(lockup)).toEqual({
      id: 'PLabc123',
      title: 'Coding Jams',
      subtitle: 'Lofi Girl · Playlist',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg'
    })

    const withVl = {
      id: 'VLWL',
      title: { simpleText: 'Watch Later' },
      author: { name: 'YouTube' },
      thumbnails: [{ url: 'https://i.ytimg.com/vi/wl/hqdefault.jpg', width: 480 }]
    }
    expect(mapPlaylistSummary(withVl)).toEqual({
      id: 'WL',
      title: 'Watch Later',
      subtitle: 'YouTube',
      thumbnailUrl: 'https://i.ytimg.com/vi/wl/hqdefault.jpg'
    })
  })

  it('extracts TV playlist tiles while rejecting plain videos and system pages', () => {
    const playlistTile = {
      contentType: 'TILE_CONTENT_TYPE_PLAYLIST',
      onSelectCommand: { browseEndpoint: { browseId: 'VLLL' } },
      header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: 'https://i/ll.jpg', width: 480 }] } } },
      metadata: {
        tileMetadataRenderer: {
          title: { simpleText: 'Liked videos' },
          lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: '42 videos' } } }] } }]
        }
      }
    }
    const systemTile = {
      onSelectCommand: { browseEndpoint: { browseId: 'FEhistory' } },
      metadata: { tileMetadataRenderer: { title: { simpleText: 'History' } } }
    }
    const videoTileWithPlaylist = {
      contentId: 'dQw4w9WgXcQ',
      contentType: 'TILE_CONTENT_TYPE_VIDEO',
      onSelectCommand: { watchEndpoint: { videoId: 'dQw4w9WgXcQ', playlistId: 'PLxyz' } },
      metadata: { tileMetadataRenderer: { title: { simpleText: 'Video inside playlist' } } }
    }

    expect(mapTvTileToPlaylist(playlistTile)).toEqual({
      id: 'LL',
      title: 'Liked videos',
      subtitle: '42 videos',
      thumbnailUrl: 'https://i/ll.jpg'
    })
    expect(mapTvTileToPlaylist(systemTile)).toBeNull()
    expect(mapTvTileToPlaylist(videoTileWithPlaylist)).toBeNull()

    const raw = {
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      shelfRenderer: {
                        content: {
                          horizontalListRenderer: {
                            items: [
                              { tileRenderer: playlistTile },
                              { tileRenderer: systemTile },
                              { tileRenderer: videoTileWithPlaylist }
                            ]
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
          }
        }
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(extractTvBrowsePlaylists(raw as any)).toEqual([
      { id: 'LL', title: 'Liked videos', subtitle: '42 videos', thumbnailUrl: 'https://i/ll.jpg' }
    ])
  })

  it('extracts TV twoColumnRenderer playlist detail and continuation token', () => {
    const raw = {
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                twoColumnRenderer: {
                  leftColumn: {
                    entityMetadataRenderer: {
                      title: { simpleText: 'Select Lectures' },
                      bylines: [
                        { lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: 'Lex Fridman' } } }] } }
                      ]
                    }
                  },
                  rightColumn: {
                    playlistVideoListRenderer: {
                      contents: [tile('v1'), tile('v2')],
                      continuations: [{ nextContinuationData: { continuation: 'CONT_TOKEN_1' } }]
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parsed = extractTvPlaylistDetail(raw as any, 'VLPL123')
    expect(parsed?.nextContinuation).toBe('CONT_TOKEN_1')
    expect(parsed?.data).toEqual({
      id: 'PL123',
      title: 'Select Lectures',
      subtitle: 'Lex Fridman',
      thumbnailUrl: 'https://i/v1.jpg',
      items: expect.arrayContaining([
        expect.objectContaining({ id: 'v1', title: 'Video v1' }),
        expect.objectContaining({ id: 'v2', title: 'Video v2' })
      ])
    })
  })
})

describe('channel subscribe, shorts mapper, and playlist mutations', () => {
  it('extracts TV subscribeButtonRenderer state and calls TV subscribe endpoint', async () => {
    const raw = {
      header: {
        feedTabbedHeaderRenderer: {
          subscribeButton: {
            subscribeButtonRenderer: {
              subscribed: true,
              subscribeEndpoint: { params: 'SUB_P' },
              unsubscribeEndpoint: { params: 'UNSUB_P' }
            }
          }
        }
      }
    }
    expect(extractTvSubscribeState(raw)).toEqual({
      subscribed: true,
      subscribeParams: 'SUB_P',
      unsubscribeParams: 'UNSUB_P'
    })

    const execute = vi.fn(async (endpoint: string) => {
      if (endpoint === '/browse') return { data: raw }
      return { data: {} }
    })
    const fakeClient = {
      session: { logged_in: true },
      actions: { execute }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(toggleChannelSubscribe(fakeClient as any, 'UC123', false)).resolves.toBe(false)
    expect(execute).toHaveBeenCalledWith('/subscription/unsubscribe', {
      channelIds: ['UC123'],
      params: 'UNSUB_P',
      client: 'TV'
    })
  })

  it('maps channel LockupView without author row and ShortsLockupView items', () => {
    const channelVideo = {
      type: 'LockupView',
      content_id: 'abc12345678',
      content_type: 'VIDEO',
      metadata: {
        title: { text: 'Deep Dive' },
        metadata: {
          metadata_rows: [
            { metadata_parts: [{ text: { text: '12K views' } }, { text: { text: '3 weeks ago' } }] }
          ]
        }
      }
    }
    expect(mapFeedNodeToCard(channelVideo, { name: 'Lex Fridman', id: 'UC_LEX' })).toMatchObject({
      id: 'abc12345678',
      channelName: 'Lex Fridman',
      channelId: 'UC_LEX',
      publishedText: '3 weeks ago'
    })

    const shortNode = {
      type: 'ShortsLockupView',
      entity_id: 'shorts-shelf-item-xyz98765432',
      accessibility_text: 'Quick Tip, 4K views - play Short',
      thumbnail_view_model: { image: [{ url: 'https://i/short.jpg', width: 405 }] }
    }
    expect(mapShortNodeToCard(shortNode, { name: 'Dev Channel', id: 'UC_DEV' })).toMatchObject({
      id: 'xyz98765432',
      title: 'Quick Tip',
      channelName: 'Dev Channel',
      channelId: 'UC_DEV',
      thumbnailUrl: 'https://i/short.jpg'
    })
  })

  it('creates a playlist and adds a video via TV endpoints', async () => {
    const execute = vi.fn(async (endpoint: string) => {
      if (endpoint === '/playlist/create') return { data: { playlistId: 'PL_NEW_1' } }
      return { data: {} }
    })
    const fakeClient = {
      session: { logged_in: true },
      actions: { execute }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const created = await createUserPlaylist(fakeClient as any, {
      title: 'Watch Tonight',
      videoIds: ['vid123'],
      privacy: 'UNLISTED'
    })
    expect(created).toEqual({
      id: 'PL_NEW_1',
      title: 'Watch Tonight',
      subtitle: 'Unlisted · 1 video',
      thumbnailUrl: 'https://i.ytimg.com/vi/vid123/hqdefault.jpg'
    })
    expect(execute).toHaveBeenCalledWith('/playlist/create', {
      title: 'Watch Tonight',
      videoIds: ['vid123'],
      privacyStatus: 'UNLISTED',
      client: 'TV'
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await addVideoToUserPlaylist(fakeClient as any, 'VLPL_NEW_1', 'vid456')
    expect(execute).toHaveBeenCalledWith('/browse/edit_playlist', {
      playlistId: 'PL_NEW_1',
      actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: 'vid456' }],
      client: 'TV'
    })
  })
})

describe('resolveMusicVideoCounterpart', () => {
  it('prefers official music video or visualizer over - Topic / audio tracks', async () => {
    const fakeInnertube = {
      music: {
        search: vi.fn(async () => ({
          contents: [
            {
              contents: [
                {
                  id: 'topicAudioId',
                  title: 'Enough For Me',
                  artists: [{ name: 'GRAHAM - Topic' }]
                },
                {
                  id: 'mvVideoId',
                  title: 'Enough For Me (Official Music Video)',
                  artists: [{ name: 'GRAHAM' }]
                }
              ]
            }
          ]
        }))
      },
      search: vi.fn(async () => ({
        videos: [
          {
            video_id: 'lyricVidId',
            title: { text: 'GRAHAM - Enough For Me (Official Audio)' },
            author: { name: 'GRAHAM - Topic' }
          },
          {
            video_id: 'vizVideoId',
            title: { text: 'GRAHAM - Enough For Me (Visualizer)' },
            author: { name: 'GRAHAM' }
          }
        ]
      }))
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resolved = await resolveMusicVideoCounterpart(fakeInnertube as any, 'Enough For Me', 'GRAHAM', 'topicAudioId')
    expect(resolved).toBe('mvVideoId')
  })

  it('picks visualizer from main YouTube search when YTMusic returns only - Topic audio', async () => {
    const fakeInnertube = {
      music: {
        search: vi.fn(async () => ({
          contents: [
            {
              contents: [
                {
                  id: 'otherTopic',
                  title: 'Enough For Me',
                  artists: [{ name: 'GRAHAM - Topic' }]
                }
              ]
            }
          ]
        }))
      },
      search: vi.fn(async () => ({
        videos: [
          {
            video_id: 'vizVideoId',
            title: { text: 'GRAHAM - Enough For Me (Official Visualizer)' },
            author: { name: 'GRAHAM' }
          }
        ]
      }))
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resolved = await resolveMusicVideoCounterpart(fakeInnertube as any, 'Enough For Me', 'GRAHAM', 'topicAudioId')
    expect(resolved).toBe('vizVideoId')
  })
})
