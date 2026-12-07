/**
 * The player's volume mix: pure parts, kept apart from storage so they can be
 * tested. See volume-mix.ts.
 *
 * - Master: everything the game plays.
 * - SFX: UI sounds and stingers.
 * - Scene: the scene's sound, and the takes played back over it.
 *
 * Master scales the other two. Mic setup's chimes and beats, and hearing your
 * own test recording, aren't part of the mix: they have to be heard.
 */

export const MIX_CHANNELS = ["master", "sfx", "scene"] as const
export type MixChannel = (typeof MIX_CHANNELS)[number]

export interface ChannelSetting {
  /** 0 to 1. */
  volume: number
  muted: boolean
}

export type VolumeMix = Record<MixChannel, ChannelSetting>

export const DEFAULT_MIX: VolumeMix = {
  master: { volume: 1, muted: false },
  sfx: { volume: 0.7, muted: false },
  scene: { volume: 1, muted: false },
}

/** How loud a channel plays, 0 to 1, after mute and Master. Master's own level is just Master. */
export function channelGain(mix: VolumeMix, channel: MixChannel): number {
  const master = mix.master.muted ? 0 : mix.master.volume
  if (channel === "master") return master
  const own = mix[channel]
  return own.muted ? 0 : own.volume * master
}

export function clampVolume(volume: number): number {
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0
}

function parseChannel(raw: unknown): Partial<ChannelSetting> {
  if (!raw || typeof raw !== "object") return {}
  const { volume, muted } = raw as Record<string, unknown>
  const out: Partial<ChannelSetting> = {}
  if (typeof volume === "number" && volume >= 0 && volume <= 1) out.volume = volume
  if (typeof muted === "boolean") out.muted = muted
  return out
}

/**
 * Reads a saved mix, keeping only valid values. `legacySfx` is what the
 * game saved before the mix existed (just a sound effects volume and mute),
 * used for SFX when the mix has none.
 */
export function parseMix(saved: string | null, legacySfx: string | null = null): VolumeMix {
  const parse = (text: string | null): unknown => {
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  const mix = parse(saved) as Record<string, unknown> | null
  const sfx = mix && typeof mix === "object" && "sfx" in mix ? mix.sfx : parse(legacySfx)
  return {
    master: { ...DEFAULT_MIX.master, ...parseChannel(mix?.master) },
    sfx: { ...DEFAULT_MIX.sfx, ...parseChannel(sfx) },
    scene: { ...DEFAULT_MIX.scene, ...parseChannel(mix?.scene) },
  }
}
