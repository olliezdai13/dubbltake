/**
 * Sound effects.
 *
 * - `playSfx(slot)` plays a named slot: the file in public/sfx/ if there is
 *   one, a synthesized placeholder if not.
 * - Volume and mute are the SFX channel of the player's volume mix
 *   (audio/volume-mix.ts), scaled by Master.
 * - Quiet mode silences everything, so the mic never picks up game audio.
 *   Screens turn it on while dubbing with `useSfxQuiet(true)`.
 *
 * Browsers only allow audio after a user gesture, so the audio context is
 * created on the first tap, click or key press, and the files are looked for
 * then. Until a file has loaded, its slot plays the placeholder.
 */

import { useEffect, useSyncExternalStore } from "react"
import { GESTURE_EVENTS } from "../audio/unlock-on-gesture"
import { getChannelGain, onVolumeMixChange } from "../audio/volume-mix"
import { SFX_SLOTS, slotGain, type SfxSlot } from "./slots"
import { playSynth } from "./synth"

export interface SfxSettings {
  /** Set by the game while recording could happen. Silences every sound effect. */
  quiet: boolean
}

const EXTENSIONS = ["mp3", "ogg"] as const

let settings: SfxSettings = { quiet: false }
const listeners = new Set<() => void>()
let quietHolds = 0

let ctx: AudioContext | null = null
let master: GainNode | null = null
const files = new Map<SfxSlot, AudioBuffer | "missing" | "loading">()
const playing = new Set<() => void>()

function update(next: Partial<SfxSettings>): void {
  settings = { ...settings, ...next }
  applyVolume()
  for (const listener of listeners) listener()
}

function applyVolume(): void {
  if (master && ctx) master.gain.setTargetAtTime(audibleVolume(), ctx.currentTime, 0.01)
  if (!isAudible()) stopAllSfx()
}

onVolumeMixChange(applyVolume)

function isAudible(): boolean {
  return !settings.quiet && getChannelGain("sfx") > 0
}

/** A hidden tab stays silent: nobody is watching what the sound is for, and they'd all land at once on return. */
function onScreen(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible"
}

function audibleVolume(): number {
  return isAudible() ? getChannelGain("sfx") : 0
}

export function getSfxSettings(): SfxSettings {
  return settings
}

/**
 * Quiet mode, counted so several screens can ask for it at once. Prefer
 * `useSfxQuiet`, which releases its hold when the screen goes away.
 */
export function holdSfxQuiet(): () => void {
  quietHolds += 1
  update({ quiet: true })
  let released = false
  return () => {
    if (released) return
    released = true
    quietHolds -= 1
    if (quietHolds === 0) update({ quiet: false })
  }
}

/** Silences every sound effect while `active`, e.g. for the whole dubbing screen. */
export function useSfxQuiet(active: boolean): void {
  useEffect(() => (active ? holdSfxQuiet() : undefined), [active])
}

/** The settings, re-rendering on change. */
export function useSfxSettings(): SfxSettings {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSfxSettings,
  )
}

export interface PlaySfxOptions {
  /** Scales this one sound, 0 to 1. For low-key interaction sounds on dark screens. */
  volume?: number
}

/**
 * Plays a slot now. Returns a function that stops it early (for long
 * sounds like the projector rattle). Does nothing before the first user
 * gesture, or while muted or quiet.
 */
export function playSfx(slot: SfxSlot, options: PlaySfxOptions = {}): () => void {
  if (!ctx || !master || !isAudible() || !onScreen()) return () => {}
  const volume = slotGain(slot, options.volume)
  const file = files.get(slot)
  let stop: () => void
  if (file instanceof AudioBuffer) {
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = volume
    src.buffer = file
    src.connect(gain).connect(master)
    src.start()
    stop = () => {
      try {
        src.stop()
      } catch {
        // Already ended.
      }
    }
    src.onended = () => playing.delete(stop)
  } else {
    stop = playSynth(ctx, slot, master, volume)
    window.setTimeout(() => playing.delete(stop), 4000)
  }
  playing.add(stop)
  return () => {
    stop()
    playing.delete(stop)
  }
}

/** Cuts off every sound that's playing. */
export function stopAllSfx(): void {
  for (const stop of playing) stop()
  playing.clear()
}

/** Whether a slot is using a real file (true) or the placeholder. */
export function sfxHasFile(slot: SfxSlot): boolean {
  return files.get(slot) instanceof AudioBuffer
}

async function loadFile(audio: AudioContext, slot: SfxSlot): Promise<void> {
  files.set(slot, "loading")
  for (const ext of EXTENSIONS) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}sfx/${slot}.${ext}`)
      // A static host may answer a missing file with the app's index.html.
      if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("audio/")) continue
      files.set(slot, await audio.decodeAudioData(await res.arrayBuffer()))
      for (const listener of listeners) listener()
      return
    } catch {
      // Try the next extension, then fall back to the placeholder.
    }
  }
  files.set(slot, "missing")
}

function unlock(): void {
  if (ctx) {
    // Also Safari's "interrupted", after a phone call or a trip to the home screen.
    if ((ctx.state as string) !== "running") void ctx.resume().catch(() => {})
    return
  }
  ctx = new AudioContext()
  // Safari can make it suspended even during a gesture, and only a resume() in one starts it.
  void ctx.resume().catch(() => {})
  master = ctx.createGain()
  master.gain.value = audibleVolume()
  master.connect(ctx.destination)
  for (const slot of SFX_SLOTS) void loadFile(ctx, slot)
  for (const listener of listeners) listener()
}

if (typeof window !== "undefined") {
  // pointerdown is early on desktop, but Safari on iPhone only lets audio start from touchend or click.
  for (const type of ["pointerdown", ...GESTURE_EVENTS]) window.addEventListener(type, unlock, { capture: true, passive: true })
}
