/**
 * Hold OK on a card or track to open its actions (add to queue, save to playlist, start radio…).
 *
 * On desktop those are small hover buttons next to each item; on TV they're hidden (styles/tv.css) and this menu
 * lists them instead. The menu clicks the item's own hidden button, so each view keeps its behaviour and needs no
 * TV-specific code. Items opt in by structure: an item scope containing an actions container.
 */

const ITEM_SCOPES = '.media-card-slot, .music-track-row-wrap, .music-quick-tile, [data-tv-menu-scope]'
const ACTION_CONTAINERS = '.media-card-actions, .music-track-actions, .music-quick-actions, [data-tv-menu-actions]'
const TITLE_SELECTORS = '.media-card-title, .music-track-title, [data-tv-menu-title]'
const HOLD_MS = 550

interface MenuAction {
  label: string
  button: HTMLButtonElement
}

interface Press {
  el: HTMLElement
  timer: ReturnType<typeof setTimeout>
  fired: boolean
}

let press: Press | null = null

function actionsFor(el: HTMLElement): MenuAction[] {
  const scope = el.closest(ITEM_SCOPES)
  if (!scope) return []
  const buttons = Array.from(
    scope.querySelectorAll<HTMLButtonElement>(`:is(${ACTION_CONTAINERS}) button:not([disabled])`)
  )
  return buttons
    .map((button) => ({
      label: (button.title || button.getAttribute('aria-label') || button.textContent || '').trim(),
      button
    }))
    .filter((a) => a.label.length > 0)
}

function titleFor(el: HTMLElement): string {
  const scope = el.closest(ITEM_SCOPES)
  return scope?.querySelector(TITLE_SELECTORS)?.textContent?.trim() ?? ''
}

/**
 * OK pressed. Returns true when the key was taken: on items with actions, activation moves to the key's release
 * so that holding it can open the menu instead.
 */
export function handleTvEnterDown(event: KeyboardEvent, active: Element | null): boolean {
  if (press) {
    // Auto-repeat while the key is held.
    event.preventDefault()
    return true
  }
  if (!(active instanceof HTMLElement)) return false
  const actions = actionsFor(active)
  if (actions.length === 0) return false
  event.preventDefault()
  const current: Press = {
    el: active,
    fired: false,
    timer: setTimeout(() => {
      current.fired = true
      openMenu(titleFor(active), actions, active)
    }, HOLD_MS)
  }
  press = current
  return true
}

/** OK released: a short press activates the item as usual. */
export function handleTvEnterUp(): void {
  if (!press) return
  const released = press
  press = null
  clearTimeout(released.timer)
  if (!released.fired && released.el.isConnected) released.el.click()
}

let closeOpenMenu: (() => void) | null = null

/** Back while the menu is open closes it. */
export function closeTvActionMenu(): boolean {
  if (!closeOpenMenu) return false
  closeOpenMenu()
  return true
}

function openMenu(title: string, actions: MenuAction[], origin: HTMLElement): void {
  closeOpenMenu?.()
  const dialog = document.createElement('dialog')
  dialog.className = 'tv-action-menu'

  if (title) {
    const heading = document.createElement('p')
    heading.className = 'tv-action-menu-title'
    heading.textContent = title
    dialog.append(heading)
  }

  const close = (): void => {
    closeOpenMenu = null
    dialog.close()
    dialog.remove()
    if (origin.isConnected) origin.focus({ preventScroll: true })
  }

  for (const action of actions) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'tv-action-menu-item'
    item.textContent = action.label
    item.addEventListener('click', () => {
      close()
      action.button.click()
    })
    dialog.append(item)
  }

  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'tv-action-menu-item tv-action-menu-item--cancel'
  cancel.textContent = 'Cancel'
  cancel.addEventListener('click', close)
  dialog.append(cancel)

  dialog.addEventListener('cancel', (e) => {
    e.preventDefault()
    close()
  })

  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector<HTMLElement>('.tv-action-menu-item')?.focus()
  closeOpenMenu = close
}
