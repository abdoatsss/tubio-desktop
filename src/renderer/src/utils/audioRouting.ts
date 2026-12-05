import { resolveDefaultSinkId } from '@shared/audioSink'

/**
 * Keeps every <audio>/<video> playing on the CURRENT system default output device.
 *
 * Chromium opens a media element's output stream once, when playback starts. If the system
 * default changes afterwards (AirPods/Bluetooth buds connect or disconnect, a utility such as
 * an audio mixer or output switcher flips the default, a virtual device like BlackHole becomes
 * default for a moment), the element can stay on the old device and the user hears nothing.
 *
 * Fix: we resolve which concrete device is the default right now ("Default - X" in
 * enumerateDevices) and point every media element at X explicitly with setSinkId. We redo this
 * on every device change, whenever playback starts, and on a light poll while anything plays,
 * so the sound always follows the default — whatever it is.
 */
type SinkElement = HTMLMediaElement & {
  sinkId?: string
  setSinkId?: (id: string) => Promise<void>
}

const POLL_MS = 2000
let currentSinkId = ''

async function readDefaultSinkId(): Promise<string> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return resolveDefaultSinkId(
      devices.filter((d) => d.kind === 'audiooutput').map((d) => ({ deviceId: d.deviceId, label: d.label }))
    )
  } catch {
    return ''
  }
}

async function applySink(el: SinkElement, sinkId: string, force = false): Promise<void> {
  if (typeof el.setSinkId !== 'function' || !sinkId) return
  if (!force && el.sinkId === sinkId) return
  try {
    await el.setSinkId(sinkId)
  } catch {
    // Device vanished mid-switch: fall back to the system alias.
    await el.setSinkId('').catch(() => undefined)
  }
}

async function sync(force = false): Promise<void> {
  const sinkId = await readDefaultSinkId()
  if (!sinkId) return
  const changed = sinkId !== currentSinkId
  currentSinkId = sinkId
  const elements = Array.from(document.querySelectorAll<SinkElement>('audio, video'))
  await Promise.all(elements.map((el) => applySink(el, sinkId, force || changed)))
}

function anythingPlaying(): boolean {
  return Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video')).some(
    (el) => !el.paused && !el.ended
  )
}

export function installAudioRouting(): void {
  const media = navigator.mediaDevices
  if (!media || typeof media.addEventListener !== 'function') return

  let debounce: ReturnType<typeof setTimeout> | null = null
  media.addEventListener('devicechange', () => {
    if (debounce) clearTimeout(debounce)
    // Bluetooth devices emit several changes while connecting; settle briefly, then re-route.
    debounce = setTimeout(() => void sync(true), 300)
  })

  // A new stream starts on play: route it to the current default before audio flows.
  document.addEventListener(
    'play',
    (e) => {
      const el = e.target as SinkElement
      void readDefaultSinkId().then((sinkId) => {
        currentSinkId = sinkId || currentSinkId
        return applySink(el, currentSinkId, true)
      })
    },
    true
  )

  // Safety net: some default switches don't fire devicechange. Cheap check while playing.
  setInterval(() => {
    if (anythingPlaying()) void sync(false)
  }, POLL_MS)

  void sync(false)
}
