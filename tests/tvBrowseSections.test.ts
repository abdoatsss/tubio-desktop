import { describe, expect, it, vi } from 'vitest'

vi.mock('youtubei.js', () => ({}))

const { extractTvBrowseSections, extractTvBrowsePlaylists, extractTvPlaylistDetail } = await import(
  '../src/main/youtube/browseService'
)
const { mapPlaylistSummary, mapTvTileToPlaylist } = await import('../src/shared/feedMapper')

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
