/**
 * The scene editor timeline's maths, kept pure so it can be tested: where a
 * pointer is in scene time, what a drag makes, which interval a click hits,
 * and how overlapping intervals stack into rows.
 */

import type { SceneClip } from "@dubbltake/shared"
import { clampTime } from "./clip-bounds"

/** The shortest interval a drag (or an edge drag) can make. */
export const MIN_INTERVAL_MS = 100

/** A press that moves less than this many pixels is a click, not a drag. */
export const CLICK_SLOP_PX = 4

/** Scene time at `x` pixels across a timeline `width` pixels wide. */
export function msAt(x: number, width: number, durationMs: number): number {
  if (width <= 0) return 0
  return clampTime((x / width) * durationMs, durationMs)
}

/** Where scene time `ms` sits across the timeline, from 0 to 1. */
export function fractionAt(ms: number, durationMs: number): number {
  return durationMs > 0 ? Math.min(Math.max(ms / durationMs, 0), 1) : 0
}

/** The interval a drag from `anchorMs` to `currentMs` makes, either way round, at least MIN_INTERVAL_MS long. */
export function dragRange(anchorMs: number, currentMs: number, durationMs: number): { startMs: number; endMs: number } {
  let startMs = clampTime(Math.min(anchorMs, currentMs), durationMs)
  let endMs = clampTime(Math.max(anchorMs, currentMs), durationMs)
  if (endMs - startMs < MIN_INTERVAL_MS) {
    endMs = Math.min(startMs + MIN_INTERVAL_MS, durationMs)
    startMs = Math.max(0, endMs - MIN_INTERVAL_MS)
  }
  return { startMs, endMs }
}

/** The clip with one edge moved to `ms`, never closer than MIN_INTERVAL_MS to the other edge. */
export function moveEdge<T extends SceneClip>(clip: T, edge: "start" | "end", ms: number, durationMs: number): T {
  const t = clampTime(ms, durationMs)
  if (edge === "start") return { ...clip, startMs: Math.min(t, Math.max(0, clip.endMs - MIN_INTERVAL_MS)) }
  return { ...clip, endMs: Math.max(t, Math.min(durationMs, clip.startMs + MIN_INTERVAL_MS)) }
}

/**
 * Which interval a press at `ms` (on row `row`, or any row if null) lands
 * on. Locked intervals are skipped, so a press inside one starts a new
 * interval instead. Where several overlap, the shortest wins: it's the
 * hardest to hit otherwise.
 */
export function hitInterval(
  ms: number,
  clips: readonly SceneClip[],
  rows: ReadonlyMap<string, number>,
  row: number | null,
  locked: ReadonlySet<string>,
): SceneClip | null {
  let best: SceneClip | null = null
  for (const clip of clips) {
    if (locked.has(clip.id) || ms < clip.startMs || ms > clip.endMs) continue
    if (row !== null && rows.get(clip.id) !== row) continue
    if (!best || clip.endMs - clip.startMs < best.endMs - best.startMs) best = clip
  }
  return best
}

/**
 * Stacks overlapping intervals into rows, first-fit in start order, so none
 * hide another. Returns each clip's row and how many rows there are (at
 * least 1).
 */
export function layoutRows(clips: readonly SceneClip[]): { rows: Map<string, number>; count: number } {
  const ends: number[] = []
  const rows = new Map<string, number>()
  const sorted = [...clips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
  for (const clip of sorted) {
    let row = ends.findIndex((end) => end <= clip.startMs)
    if (row === -1) row = ends.length
    ends[row] = clip.endMs
    rows.set(clip.id, row)
  }
  return { rows, count: Math.max(1, ends.length) }
}

/** e.g. "0:07.25" or "1:02.50": minutes, seconds and hundredths. */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 10))
  const minutes = Math.floor(total / 6000)
  const seconds = Math.floor((total % 6000) / 100)
  const hundredths = total % 100
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`
}

/** A time to the second, "1:23" (or "1:02:03" from an hour), for lengths and the playhead's label. */
export function formatMinSec(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, "0")
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`
}

/**
 * Reads a time typed as "1:02.5", "62.5" or "62": seconds, optionally with
 * minutes. Returns null if it isn't one.
 */
export function parseTime(text: string): number | null {
  const match = /^\s*(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)\s*$/.exec(text)
  if (!match) return null
  const minutes = match[1] ? Number(match[1]) : 0
  const seconds = Number(match[2])
  if (match[1] && seconds >= 60) return null
  return Math.round((minutes * 60 + seconds) * 1000)
}

/**
 * The stretch of the scene the line editor's zoomed waveform shows for a
 * line: the line plus some room either side (a third of its length, at
 * least 400 ms), kept inside the scene.
 */
export function zoomWindow(clip: Pick<SceneClip, "startMs" | "endMs">, durationMs: number): { startMs: number; endMs: number } {
  const pad = Math.max(400, (clip.endMs - clip.startMs) / 3)
  return {
    startMs: clampTime(clip.startMs - pad, durationMs),
    endMs: clampTime(clip.endMs + pad, durationMs),
  }
}

/** One video frame, for moving the thumbnail marker with the arrow keys. */
export const FRAME_MS = 1000 / 30

/** The thumbnail marker moved one frame (or one second with `big`) either way, kept within the scene. */
export function stepThumbnailMs(ms: number, direction: -1 | 1, big: boolean, durationMs: number): number {
  return clampTime(Math.round(ms + direction * (big ? 1000 : FRAME_MS)), durationMs)
}
