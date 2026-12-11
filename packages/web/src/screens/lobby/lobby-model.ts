/**
 * What the lobby shows, worked out from the game state. Pure, so the screen
 * only renders it.
 */

import {
  MAX_SCENES,
  modeFitsPlayers,
  MODES,
  sceneStatusOf,
  type GameMode,
  type GameState,
  type SelectedScene,
  type StartBlocker,
} from "@dubbltake/shared"
import { formatClock } from "../format"

/** The list with one item moved from `from` to `to`. Out-of-range moves leave it as it is. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items]
  const list = [...items]
  const [item] = list.splice(from, 1)
  list.splice(to, 0, item)
  return list
}

/** A scene's one-line summary, e.g. { length: "0:48", roles: 3, lines: 12 }. */
export function sceneSummary(scene: SelectedScene): { length: string; roles: number; lines: number } {
  return {
    length: formatClock(scene.durationMs / 1000),
    roles: scene.roles.length,
    lines: scene.roles.reduce((n, role) => n + role.clipIds.length, 0),
  }
}

/**
 * The files that fit in the `room` scene slots left (MAX_SCENES minus
 * the scenes picked), in the order given, and how many are left out.
 */
export function fitSceneFiles<T>(files: readonly T[], room: number): { take: T[]; skipped: number } {
  const take = files.slice(0, Math.max(0, room))
  return { take, skipped: files.length - take.length }
}

/** The note for scenes left out of the game at the scene cap (they're still kept in the library), or null when none were. */
export function skippedNote(skipped: number): string | null {
  if (skipped <= 0) return null
  return `${MAX_SCENES} scenes max, so ${skipped === 1 ? "1 scene is" : `${skipped} scenes are`} only in your scenes.`
}

/** e.g. "3 roles" or "1 role". */
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

/** How everyone's copy of one scene is getting on. */
export interface SceneReadiness {
  /** Players who have it. */
  ready: number
  total: number
  /** Whether anyone's download failed. */
  failed: boolean
}

export function sceneReadiness(state: GameState, sceneHash: string): SceneReadiness {
  const statuses = state.players.map((p) => sceneStatusOf(p, sceneHash))
  return {
    ready: statuses.filter((s) => s.state === "ready").length,
    total: statuses.length,
    failed: statuses.some((s) => s.state === "failed"),
  }
}

/** Why an available mode can't be picked for a room of `players`, or null when it fits (or is WIP). */
export function modeUnfitReason(mode: GameMode, players: number): string | null {
  const info = MODES[mode]
  if (!info.available || modeFitsPlayers(mode, players)) return null
  if (players < info.minPlayers) return `${info.minPlayers}+ players`
  return info.maxPlayers === 1 ? "1 player only" : `${info.maxPlayers} players max`
}

/** Why the host can't start yet, in a few words. */
export function describeBlocker(blocker: StartBlocker, state: GameState): string {
  const { minPlayers, maxPlayers } = MODES[state.settings.mode]
  switch (blocker) {
    case "no-scenes":
      return "Add a scene to start"
    case "few-players":
      // On your own: Solo is one click away in the mode picker above.
      return state.players.length === 1 ? `Needs ${minPlayers} or more players, or pick Solo` : `Needs ${minPlayers} or more players`
    case "many-players":
      return maxPlayers === 1 ? `${MODES[state.settings.mode].name} is for 1 player` : `${maxPlayers} players at most`
    case "downloading":
      return "Still downloading scenes"
  }
}
