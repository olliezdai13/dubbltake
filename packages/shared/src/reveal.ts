/**
 * What the reveal plays, worked out from the game state alone, so any front end
 * plays the same mix. Playing it is up to the front end: the scene's no-voice
 * stem throughout, plus the pieces below.
 */

import type { DubRef, Reaction, RoleCasting } from "./game-state.js"
import { sortClips, type SceneClip } from "./scene.js"

export interface RevealMix {
  /**
   * Where the scene's own voice stem plays: everywhere except the lines of
   * cast roles. That keeps roles nobody voices, and voices outside any clip
   * (lines nobody marked, or characters that aren't dubbable), as they are.
   * In scene order, never overlapping.
   */
  originalVoice: TimeRange[]
  /** Each line a player sent a take of, played from its own start time. In scene order. */
  takes: { clipId: string; sha256: string; sceneStartSec: number }[]
  /** Lines of cast roles with no take (a ghost, someone who left, or time ran out). They're silent. */
  silent: string[]
}

export function revealMix(
  clips: readonly SceneClip[],
  durationMs: number,
  cast: readonly RoleCasting[],
  dubs: Record<string, DubRef>,
): RevealMix {
  const mix: RevealMix = { originalVoice: [], takes: [], silent: [] }
  const replaced: TimeRange[] = []
  for (const clip of sortClips(clips)) {
    const playerId = cast.find((c) => c.roleId === clip.roleId)?.playerId ?? null
    if (playerId === null) continue
    replaced.push({ startSec: clip.startMs / 1000, endSec: clip.endMs / 1000 })
    const dub = dubs[clip.id]
    if (dub && dub.playerId === playerId) {
      mix.takes.push({ clipId: clip.id, sha256: dub.sha256, sceneStartSec: dub.sceneStartMs / 1000 })
    } else {
      mix.silent.push(clip.id)
    }
  }
  mix.originalVoice = voiceAround(durationMs / 1000, replaced)
  return mix
}

/** A stretch of scene time, in seconds. */
export interface TimeRange {
  startSec: number
  endSec: number
}

/**
 * Where the original voice plays when the given ranges are replaced: the
 * rest of the scene, from 0 to durationSec, in order. Replaced ranges may
 * overlap or touch.
 */
export function voiceAround(durationSec: number, replaced: readonly TimeRange[]): TimeRange[] {
  const voice: TimeRange[] = []
  let from = 0
  for (const range of [...replaced].sort((a, b) => a.startSec - b.startSec)) {
    if (range.startSec > from) voice.push({ startSec: from, endSec: Math.min(range.startSec, durationSec) })
    from = Math.max(from, range.endSec)
    if (from >= durationSec) break
  }
  if (from < durationSec) voice.push({ startSec: from, endSec: durationSec })
  return voice.filter((r) => r.endSec > r.startSec)
}

/** How long a reaction shows above its player. */
export const REACTION_SHOW_MS = 2500

/** Each player's latest reaction, if they sent one in the last REACTION_SHOW_MS, by player id. */
export function currentReactions(reactions: readonly Reaction[], hostNow: number): Map<string, Reaction> {
  const current = new Map<string, Reaction>()
  for (const reaction of reactions) {
    if (hostNow - reaction.sentAt < REACTION_SHOW_MS) current.set(reaction.playerId, reaction)
  }
  return current
}
