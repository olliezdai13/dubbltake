/**
 * The player's volume mix (Master, SFX, Scene), saved in the browser. The
 * pure parts are in volume-mix-model.ts. The settings cog changes it, and
 * whatever plays sound reads `channelGain` and follows changes.
 */

import { useSyncExternalStore } from "react"
import { channelGain, clampVolume, parseMix, type MixChannel, type VolumeMix } from "./volume-mix-model"

export { channelGain, MIX_CHANNELS, type MixChannel, type VolumeMix } from "./volume-mix-model"

const STORAGE_KEY = "dubbltake.mix"
/** Before the mix there was only a sound effects volume, saved here. */
const LEGACY_SFX_KEY = "dubbltake.sfx"

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

let mix: VolumeMix = parseMix(read(STORAGE_KEY), read(LEGACY_SFX_KEY))
const listeners = new Set<() => void>()

function update(channel: MixChannel, next: Partial<VolumeMix[MixChannel]>): void {
  mix = { ...mix, [channel]: { ...mix[channel], ...next } }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mix))
  } catch {
    // Still applies for this page.
  }
  for (const listener of listeners) listener()
}

export function getVolumeMix(): VolumeMix {
  return mix
}

export function setChannelVolume(channel: MixChannel, volume: number): void {
  update(channel, { volume: clampVolume(volume) })
}

export function setChannelMuted(channel: MixChannel, muted: boolean): void {
  update(channel, { muted })
}

/** Calls `listener` on every change. Returns the unsubscribe. */
export function onVolumeMixChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** How loud a channel plays right now, 0 to 1. */
export function getChannelGain(channel: MixChannel): number {
  return channelGain(mix, channel)
}

/** The mix, re-rendering on change. */
export function useVolumeMix(): VolumeMix {
  return useSyncExternalStore(onVolumeMixChange, getVolumeMix)
}

/**
 * Keeps a <video> at the Scene channel's level until the returned function
 * is called. iPhone Safari ignores `volume` on media elements, so there the
 * video plays at full volume (the watch-along only: dubbing and the reveal
 * play through Web Audio, which follows the mix everywhere).
 */
export function followSceneVolume(video: HTMLVideoElement): () => void {
  const apply = () => {
    video.volume = getChannelGain("scene")
  }
  apply()
  return onVolumeMixChange(apply)
}
