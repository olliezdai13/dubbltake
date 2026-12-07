/**
 * Who's on the reveal's cast chips, and who's speaking right now (also
 * used by Watch original, for its role tags). Pure, so
 * the screen just renders it (screens/Reveal.tsx).
 */

import type { PlayerId, RoleCasting, SceneClip } from "@dubbltake/shared"

/** One chip: a player and the roles they voiced, in scene order. */
export interface CastChip {
  playerId: PlayerId
  roleIds: string[]
}

/**
 * One chip per player in the round's cast, ordered by their first role in
 * `roleOrder`. Spectators hold no role, so they get no chip.
 */
export function castChips(cast: readonly RoleCasting[], roleOrder: readonly string[]): CastChip[] {
  const chips = new Map<PlayerId, CastChip>()
  for (const roleId of roleOrder) {
    const playerId = cast.find((c) => c.roleId === roleId)?.playerId
    if (playerId === undefined) continue
    const chip = chips.get(playerId) ?? { playerId, roleIds: [] }
    chip.roleIds.push(roleId)
    chips.set(playerId, chip)
  }
  return [...chips.values()]
}

/**
 * Roles with a line playing at `sceneSec`: the clip's range covers it.
 * Several at once if lines overlap.
 */
export function speakingRoles(clips: readonly SceneClip[], sceneSec: number): Set<string> {
  const ms = sceneSec * 1000
  const speaking = new Set<string>()
  for (const clip of clips) {
    if (ms >= clip.startMs && ms < clip.endMs) speaking.add(clip.roleId)
  }
  return speaking
}

/**
 * Players with a line playing at `sceneSec`: whoever holds the role of a
 * clip whose range covers it. A line with no take still lights its player,
 * so the room can see whose line it is, even when it plays silent.
 */
export function speakingPlayers(clips: readonly SceneClip[], cast: readonly RoleCasting[], sceneSec: number): Set<PlayerId> {
  const holder = new Map(cast.map((c) => [c.roleId, c.playerId]))
  const speaking = new Set<PlayerId>()
  for (const roleId of speakingRoles(clips, sceneSec)) {
    const playerId = holder.get(roleId)
    if (playerId !== undefined) speaking.add(playerId)
  }
  return speaking
}
