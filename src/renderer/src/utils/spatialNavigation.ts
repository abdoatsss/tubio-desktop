export type NavDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

const TOLERANCE = 4
const PERPENDICULAR_WEIGHT = 2.5

export function isNavDirection(key: string): key is NavDirection {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight'
  )
}

/**
 * Finds the best visual spatial focus target inside `container` using live DOM geometry.
 * Returns null if no candidate exists in that direction so callers can preserve native scrolling.
 */
export function findSpatialCandidate(
  container: HTMLElement,
  current: HTMLElement,
  direction: NavDirection,
  selector = '[data-spatial-item="true"]'
): HTMLElement | null {
  const all = Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el !== current && isElementVisible(el)
  )
  return pickSpatialCandidate(current.getBoundingClientRect(), all, direction)
}

/**
 * Picks the best candidate in `direction` from `current` (a rect), using live geometry: items overlapping on the
 * perpendicular axis win by distance; otherwise distance is weighed against perpendicular offset.
 */
export function pickSpatialCandidate(
  cur: DOMRect,
  all: HTMLElement[],
  direction: NavDirection
): HTMLElement | null {
  if (all.length === 0) return null

  const curCx = cur.left + cur.width / 2
  const curCy = cur.top + cur.height / 2

  const aligned: Array<{ el: HTMLElement; gap: number; offset: number }> = []
  const fallback: Array<{ el: HTMLElement; score: number }> = []

  for (const el of all) {
    const r = el.getBoundingClientRect()
    let inDirection = false
    let gap = 0
    let perpOverlap = false
    let perpOffset = 0

    switch (direction) {
      case 'ArrowRight':
        inDirection = r.left >= cur.right - TOLERANCE
        gap = Math.max(0, r.left - cur.right)
        perpOverlap = r.bottom > cur.top + TOLERANCE && r.top < cur.bottom - TOLERANCE
        perpOffset = Math.abs(r.top + r.height / 2 - curCy)
        break
      case 'ArrowLeft':
        inDirection = r.right <= cur.left + TOLERANCE
        gap = Math.max(0, cur.left - r.right)
        perpOverlap = r.bottom > cur.top + TOLERANCE && r.top < cur.bottom - TOLERANCE
        perpOffset = Math.abs(r.top + r.height / 2 - curCy)
        break
      case 'ArrowDown':
        inDirection = r.top >= cur.bottom - TOLERANCE
        gap = Math.max(0, r.top - cur.bottom)
        perpOverlap = r.right > cur.left + TOLERANCE && r.left < cur.right - TOLERANCE
        perpOffset = Math.abs(r.left + r.width / 2 - curCx)
        break
      case 'ArrowUp':
        inDirection = r.bottom <= cur.top + TOLERANCE
        gap = Math.max(0, cur.top - r.bottom)
        perpOverlap = r.right > cur.left + TOLERANCE && r.left < cur.right - TOLERANCE
        perpOffset = Math.abs(r.left + r.width / 2 - curCx)
        break
    }

    if (!inDirection) continue

    if (perpOverlap) {
      aligned.push({ el, gap, offset: perpOffset })
    } else {
      fallback.push({ el, score: gap + PERPENDICULAR_WEIGHT * perpOffset })
    }
  }

  if (aligned.length > 0) {
    aligned.sort((a, b) => a.gap - b.gap || a.offset - b.offset)
    return aligned[0]?.el ?? null
  }

  if (fallback.length > 0) {
    fallback.sort((a, b) => a.score - b.score)
    return fallback[0]?.el ?? null
  }

  return null
}

function isElementVisible(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility()
  }
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}
