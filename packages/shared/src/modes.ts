/**
 * Game modes. Collaborate and Solo are playable; the others are listed so the
 * lobby can show them greyed out, and the host rejects them.
 */

import type { DubbingTime } from "./pace.js"

export type GameMode = "collaborate" | "versus" | "team-versus" | "solo"

export interface ModeInfo {
  name: string
  minPlayers: number
  maxPlayers: number
  /** False for modes that are Future work. */
  available: boolean
}

export const MODES: Record<GameMode, ModeInfo> = {
  solo: { name: "Solo", minPlayers: 1, maxPlayers: 1, available: true },
  collaborate: { name: "Collaborate", minPlayers: 2, maxPlayers: 8, available: true },
  versus: { name: "Versus", minPlayers: 2, maxPlayers: 8, available: false },
  "team-versus": { name: "Team Versus", minPlayers: 4, maxPlayers: 16, available: false },
}

/** In the order the lobby lists them. */
export const GAME_MODES = Object.keys(MODES) as GameMode[]

export function isPlayableMode(value: unknown): value is GameMode {
  return typeof value === "string" && value in MODES && MODES[value as GameMode].available
}

/** Whether `playerCount` is within the mode's min and max player limits. */
export function modeFitsPlayers(mode: GameMode, playerCount: number): boolean {
  const { minPlayers, maxPlayers } = MODES[mode]
  return playerCount >= minPlayers && playerCount <= maxPlayers
}

/**
 * Keeps `current` if it fits `playerCount`, otherwise picks the first
 * available mode that does (Solo for 1, Collaborate for 2–8). If no
 * available mode fits (e.g. 0 or 9+ players), leaves `current` as it is.
 */
export function fitModeForPlayers(current: GameMode, playerCount: number): GameMode {
  if (modeFitsPlayers(current, playerCount)) return current
  return GAME_MODES.find((mode) => MODES[mode].available && modeFitsPlayers(mode, playerCount)) ?? current
}

/**
 * Solo: one player voices every role. There's no one to vote with, so a
 * round goes watch, dub, reveal, and on to the next scene: no role
 * selection, voting, round results, scores or trophies.
 */
export function isSolo(mode: GameMode): boolean {
  return mode === "solo"
}

/** Solo is untimed by default so one player can take their time; group modes are timed. */
export function defaultDubbingTime(mode: GameMode): DubbingTime {
  return isSolo(mode) ? "unlimited" : "normal"
}
