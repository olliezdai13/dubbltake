/**
 * Keeps clip times inside the scene, so an edited clip always passes the
 * manifest check on export (`parseSceneManifest` in @dubbltake/shared).
 *
 * `durationMs` must be the scene length export writes to the manifest:
 * `LocalScene.media.original.durationMs` (the video as measured on load).
 */

import type { SceneClip } from "@dubbltake/shared"

/** A whole number of milliseconds in [0, durationMs]. Anything not a finite number becomes 0. */
export function clampTime(ms: number, durationMs: number): number {
  if (!Number.isFinite(ms)) return 0
  return Math.min(Math.max(Math.round(ms), 0), Math.max(durationMs, 0))
}

/**
 * The clip with both edges moved inside [0, durationMs]. Does not reorder
 * them: a clip that ends at or before its start stays that way, so the
 * editor can flag it rather than guess which edge the user meant.
 */
export function clampClip<T extends SceneClip>(clip: T, durationMs: number): T {
  const startMs = clampTime(clip.startMs, durationMs)
  const endMs = clampTime(clip.endMs, durationMs)
  return startMs === clip.startMs && endMs === clip.endMs ? clip : { ...clip, startMs, endMs }
}

/**
 * A new clip of up to `lengthMs` starting at `atMs`, kept inside the scene.
 * At the very end it starts 1 ms early, so it is never empty.
 */
export function newClipRange(atMs: number, lengthMs: number, durationMs: number): { startMs: number; endMs: number } {
  const startMs = Math.min(clampTime(atMs, durationMs), Math.max(durationMs - 1, 0))
  return { startMs, endMs: clampTime(startMs + lengthMs, durationMs) }
}
