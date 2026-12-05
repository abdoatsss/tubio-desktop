import { describe, expect, it, vi } from 'vitest'

vi.mock('youtubei.js', () => ({}))

const { extractTvBrowseSections } = await import('../src/main/youtube/browseService')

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
