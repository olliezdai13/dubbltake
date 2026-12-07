/**
 * The dubs a player can still download: the game's rounds while it's on, then
 * the last game's from the lobby until the next game starts. Every screen that
 * offers downloads lists these, so a video started on one screen is found again
 * on the next.
 */

import { playedRounds, type DubRef, type GameState, type RoleCasting, type SelectedScene } from "./game-state.js"
import type { ScenePackage } from "./scene-package.js"

export interface KeptDub {
  /** Identifies this exact dub (scene, cast and takes), so a video of it can be found again from any screen. */
  key: string
  /** Which round of its game, from 1. */
  roundNumber: number
  scene: SelectedScene
  cast: RoleCasting[]
  dubs: Record<string, DubRef>
  /** The scene's files, if this player has them. Without them there's no video to make. */
  pkg: ScenePackage | null
}

/** Every round of the game in `state` that has takes, as kept dubs. */
export function keptDubsOf(state: GameState, sceneOf: (sceneHash: string) => ScenePackage | undefined): KeptDub[] {
  return playedRounds(state).map((round, i) => ({
    key: dubKey(round.scene.sceneHash, round.cast, round.dubs),
    roundNumber: i + 1,
    scene: round.scene,
    cast: round.cast,
    dubs: round.dubs,
    pkg: sceneOf(round.scene.sceneHash) ?? null,
  }))
}

/** The same for the same scene, cast and takes, in any order; different if any take changes. */
export function dubKey(sceneHash: string, cast: readonly RoleCasting[], dubs: Record<string, DubRef>): string {
  const roles = cast.map((c) => `${c.roleId}=${c.playerId}`).sort()
  const takes = Object.entries(dubs)
    .map(([clipId, dub]) => `${clipId}=${dub.sha256}`)
    .sort()
  return `${sceneHash}|${roles.join(",")}|${takes.join(",")}`
}
