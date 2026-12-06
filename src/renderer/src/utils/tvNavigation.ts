import { isNavDirection, pickSpatialCandidate, type NavDirection } from './spatialNavigation'
import { closeTvActionMenu, handleTvEnterDown, handleTvEnterUp } from './tvActionMenu'

/** True in the Android TV build (vite.tv.config.ts). */
export const IS_TV = import.meta.env.VITE_TUBIO_TV === '1'

/**
 * Remote-control navigation for Tubio TV.
 *
 * One capture-phase key listener moves focus spatially between whatever is on screen, so every view works with a
 * D-pad without per-view code. Views that need the arrows themselves (the player while its controls are hidden)
 * register a key owner: owners see each key first, newest first, and a key they handle goes nowhere else.
 * Back comes from the Android host as `window.__tubioBack()`.
 */

export type TvKeyOwner = (event: KeyboardEvent) => boolean
export type TvMediaKey = 'playpause' | 'play' | 'pause' | 'next' | 'previous' | 'forward' | 'rewind' | 'stop'

const owners: TvKeyOwner[] = []
const backHandlers: Array<() => boolean> = []

const FOCUSABLE = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[data-spatial-item="true"]'
].join(',')

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'password', 'number', 'tel'])

/** Lets a view take keys before spatial navigation. Returns the unregister function. */
export function pushTvKeyOwner(owner: TvKeyOwner): () => void {
  owners.push(owner)
  return () => {
    const i = owners.lastIndexOf(owner)
    if (i >= 0) owners.splice(i, 1)
  }
}

/** Back handlers run newest first; return true when Back was used. */
export function pushTvBackHandler(handler: () => boolean): () => void {
  backHandlers.push(handler)
  return () => {
    const i = backHandlers.lastIndexOf(handler)
    if (i >= 0) backHandlers.splice(i, 1)
  }
}

/** Media keys from the remote (play/pause, next, …), forwarded by the Android host. */
export function onTvMediaKey(listener: (key: TvMediaKey) => void): () => void {
  const handler = (e: Event): void => listener((e as CustomEvent<TvMediaKey>).detail)
  window.addEventListener('tubio-media-key', handler)
  return () => window.removeEventListener('tubio-media-key', handler)
}

function isUsable(el: HTMLElement): boolean {
  if (el.closest('[inert], [data-tv-skip="true"], [aria-hidden="true"]')) return false
  const style = getComputedStyle(el)
  if (style.visibility === 'hidden' || style.display === 'none') return false
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return false
  const r = el.getBoundingClientRect()
  return r.width > 1 && r.height > 1
}

/** The top-most open modal dialog, or the whole page. */
function navigationRoot(): HTMLElement {
  const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'))
  return dialogs[dialogs.length - 1] ?? document.body
}

function candidatesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isUsable)
}

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type)
}

export function focusTvElement(el: HTMLElement): void {
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
}

/** Focuses the view's preferred element: `[data-tv-autofocus]`, else the first item in the main area. */
export function focusTvDefault(root: HTMLElement = navigationRoot()): boolean {
  const preferred = Array.from(root.querySelectorAll<HTMLElement>('[data-tv-autofocus="true"]')).find(isUsable)
  const main = root.querySelector<HTMLElement>('.desktop-main')
  // Coming back from a layer (player, channel…): return to where the user was.
  const remembered = main ? lastFocusInZone.get(main) : undefined
  const target =
    preferred ??
    (remembered && remembered.isConnected && root.contains(remembered) && isUsable(remembered)
      ? remembered
      : undefined) ??
    (main ? candidatesIn(main).find((el) => !isTextField(el)) : undefined) ??
    candidatesIn(root).find((el) => !isTextField(el))
  if (!target) return false
  focusTvElement(target)
  return true
}

/**
 * Zones are areas the focus stays in while moving up and down (the sidebar, the page content, a player, a
 * dialog). Left/Right may cross into another zone, which takes back the item that was focused there last.
 */
const ZONE_SELECTOR = '[data-tv-zone], .tv-sidebar, .desktop-main, .player-stage, .music-player, dialog'
const lastFocusInZone = new WeakMap<Element, HTMLElement>()

function zoneOf(el: Element): Element | null {
  return el.closest(ZONE_SELECTOR)
}

/**
 * For crossing into a neighbouring zone that overlaps the current one (the sidebar floats over the page's left
 * edge): anything whose centre lies in the direction counts, nearest by vertical distance first.
 */
function pickLoosely(rect: DOMRect, candidates: HTMLElement[], direction: 'ArrowLeft' | 'ArrowRight'): HTMLElement | null {
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const el of candidates) {
    const r = el.getBoundingClientRect()
    const ex = r.left + r.width / 2
    if (direction === 'ArrowLeft' ? ex >= cx : ex <= cx) continue
    const score = Math.abs(r.top + r.height / 2 - cy) * 2 + Math.abs(ex - cx)
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  return best
}

function moveFocus(direction: NavDirection): void {
  const root = navigationRoot()
  const active = document.activeElement as HTMLElement | null
  if (!active || active === document.body || !root.contains(active) || !isUsable(active)) {
    focusTvDefault(root)
    return
  }
  const others = candidatesIn(root).filter((el) => el !== active && !active.contains(el))
  const rect = active.getBoundingClientRect()
  const zone = zoneOf(active)
  const inZone = others.filter((el) => zoneOf(el) === zone)

  let next = pickSpatialCandidate(rect, inZone, direction)
  const vertical = direction === 'ArrowUp' || direction === 'ArrowDown'
  if (!next && !vertical) {
    next = pickSpatialCandidate(rect, others, direction) ?? pickLoosely(rect, others, direction)
    const targetZone = next ? zoneOf(next) : null
    if (next && targetZone && targetZone !== zone) {
      const remembered = lastFocusInZone.get(targetZone)
      const current = targetZone.querySelector<HTMLElement>('[aria-current="page"]')
      if (remembered && remembered.isConnected && isUsable(remembered)) next = remembered
      else if (current && isUsable(current)) next = current
    }
  }
  if (next) focusTvElement(next)
}

function onKeyDown(event: KeyboardEvent): void {
  for (let i = owners.length - 1; i >= 0; i--) {
    if (owners[i]!(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
  }

  const active = document.activeElement

  if (event.key === 'Enter') {
    if (!active || active === document.body) {
      event.preventDefault()
      focusTvDefault()
      return
    }
    if (handleTvEnterDown(event, active)) event.stopPropagation()
    return
  }

  if (!isNavDirection(event.key)) return

  // Let the caret and sliders use left/right; up/down always leaves them.
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  if (horizontal && isTextField(active)) {
    const field = active
    const atStart = field.selectionStart === 0 && field.selectionEnd === 0
    const atEnd = field.selectionStart === field.value.length
    if (!(event.key === 'ArrowLeft' ? atStart : atEnd)) return
  }
  if (horizontal && active instanceof HTMLInputElement && active.type === 'range') return

  event.preventDefault()
  event.stopPropagation()
  moveFocus(event.key)
}

let installed = false

export function installTvNavigation(): void {
  if (installed || !IS_TV) return
  installed = true
  document.documentElement.classList.add('tv-app')
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Enter') handleTvEnterUp()
    },
    true
  )
  document.addEventListener('focusin', (e) => {
    const el = e.target
    if (!(el instanceof HTMLElement)) return
    const zone = zoneOf(el)
    if (zone) lastFocusInZone.set(zone, el)
  })
  ;(window as unknown as { __tubioBack: () => boolean }).__tubioBack = () => {
    if (closeTvActionMenu()) return true
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      if (backHandlers[i]!()) return true
    }
    return false
  }
}
