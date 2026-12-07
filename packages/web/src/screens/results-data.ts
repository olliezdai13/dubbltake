/** Display data the Reveal, Voting and results screens share. */

import { DEFAULT_AVATAR, type AvatarSpec, type GameState, type PlayerId, type TrophyKind } from "@dubbltake/shared"

/** Trophy labels. Every trophy shows the same star for now. */
export const TROPHIES: Record<TrophyKind, { name: string }> = {
  "most-lines": { name: "Most lines" },
  "longest-line": { name: "Longest line" },
  "fewest-retakes": { name: "Fewest retakes" },
}

/** The stand-in face for a player who left: pale, bald and dazed (and dimmed where it shows). */
const LEFT_AVATAR: AvatarSpec = { ...DEFAULT_AVATAR, skin: "paper", hair: "bald", eyes: "dazed", mouth: "straight-line" }

/** A player's name and avatar, or a stand-in for someone who left. */
export function playerLook(state: GameState, id: PlayerId): { name: string; avatar: AvatarSpec; connected: boolean } {
  const player = state.players.find((p) => p.id === id)
  return player
    ? { name: player.name, avatar: player.avatar, connected: player.connected }
    : { name: "Someone who left", avatar: LEFT_AVATAR, connected: false }
}
