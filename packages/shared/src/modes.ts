/**
 * Game modes. Collaborate and Solo are playable; the others are listed so the
 * lobby can show them greyed out, and the host rejects them.
 */

export type GameMode = "collaborate" | "versus" | "team-versus" | "solo"

export interface ModeInfo {
  name: string
  minPlayers: number
  maxPlayers: number
  /** False for modes that are Future work. */
  available: boolean
}

export const MODES: Record<GameMode, ModeInfo> = {
  collaborate: { name: "Collaborate", minPlayers: 2, maxPlayers: 8, available: true },
  versus: { name: "Versus", minPlayers: 2, maxPlayers: 8, available: false },
  "team-versus": { name: "Team Versus", minPlayers: 4, maxPlayers: 16, available: false },
  solo: { name: "Solo", minPlayers: 1, maxPlayers: 1, available: true },
}

/** In the order the lobby lists them. */
export const GAME_MODES = Object.keys(MODES) as GameMode[]

export function isPlayableMode(value: unknown): value is GameMode {
  return typeof value === "string" && value in MODES && MODES[value as GameMode].available
}

/**
 * Solo: one player voices every role. There's no one to vote with, so a
 * round goes watch, dub, reveal, and on to the next scene: no role
 * selection, voting, round results, scores or trophies.
 */
export function isSolo(mode: GameMode): boolean {
  return mode === "solo"
}
