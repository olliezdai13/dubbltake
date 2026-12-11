/**
 * Trimming a scene to the part worth keeping, before it's processed (the
 * launcher) or once it's open (the editor). Pure, so the rules are tested:
 *
 * - A trim is a start and end in the video, at least MIN_TRIM_MS apart and no
 *   longer than a scene may be. Dragging an edge past either pushes the other
 *   edge along.
 * - After a trim the scene starts at 0: lines move back by the trim's start.
 *   A line crossing an edge is shortened to fit; one left shorter than
 *   MIN_KEPT_LINE_MS, or outside the trim altogether, is dropped.
 */

import { defaultThumbnailMs, NEW_SCENE_MAX_DURATION_MS, NEW_SCENE_MIN_DURATION_MS, type SceneClip } from "@dubbltake/shared"

export interface TrimRange {
  startMs: number
  endMs: number
}

/** The shortest a trimmed scene can be. */
export const MIN_TRIM_MS = NEW_SCENE_MIN_DURATION_MS
/** A line cut shorter than this by a trim is dropped: there's nothing left to dub. */
export const MIN_KEPT_LINE_MS = 300
/** The longest trim: a second under the longest a new scene may be, as a cut video can run a few frames long. */
export const MAX_TRIM_MS = NEW_SCENE_MAX_DURATION_MS - 1000
/** Ranges this close to the whole video count as untrimmed, so nothing is cut for a rounding slip. */
const WHOLE_SLOP_MS = 50

/** The whole video, or its first MAX_TRIM_MS if it's longer than a scene may be. */
export function initialTrim(durationMs: number, maxMs = MAX_TRIM_MS): TrimRange {
  return { startMs: 0, endMs: Math.max(0, Math.round(Math.min(durationMs, maxMs))) }
}

/**
 * `range` made valid for a video `durationMs` long: inside it, at least
 * MIN_TRIM_MS (or the whole video, if shorter) and at most `maxMs`. `moved`
 * says which edge the user is dragging: past the shortest or the longest
 * trim, it pushes the other edge along, so the trim moves whole rather than
 * getting stuck. At an end of the video, the dragged edge gives way.
 */
export function clampTrim(range: TrimRange, durationMs: number, moved: "start" | "end" = "end", maxMs = MAX_TRIM_MS): TrimRange {
  const total = Math.max(0, Math.round(durationMs))
  const min = Math.min(MIN_TRIM_MS, total)
  const max = Math.max(min, Math.min(maxMs, total))
  const within = (ms: number) => Math.min(Math.max(Math.round(Number.isFinite(ms) ? ms : 0), 0), total)
  let startMs = within(range.startMs)
  let endMs = within(range.endMs)
  if (moved === "start") {
    // Past the shortest or longest trim, the start pushes the end along: the whole part moves.
    endMs = Math.min(Math.max(endMs, startMs + min), startMs + max)
    if (endMs > total) [startMs, endMs] = [total - min, total]
  } else {
    startMs = Math.max(Math.min(startMs, endMs - min), endMs - max)
    if (startMs < 0) [startMs, endMs] = [0, min]
  }
  return { startMs, endMs }
}

/** `range` moved by `byMs` as a whole, keeping its length and staying inside the video. */
export function shiftTrim(range: TrimRange, byMs: number, durationMs: number): TrimRange {
  const length = trimLength(range)
  const startMs = Math.round(Math.min(Math.max(range.startMs + byMs, 0), Math.max(0, durationMs - length)))
  return { startMs, endMs: startMs + length }
}

/**
 * Why `range` can't be made into a scene from a video `durationMs` long, or
 * null if it can: checked before cutting, whatever the handles allowed.
 */
export function trimProblem(range: TrimRange, durationMs: number, maxMs = MAX_TRIM_MS): string | null {
  const ok = (ms: number) => Number.isFinite(ms) && ms >= 0 && ms <= durationMs
  if (!ok(range.startMs) || !ok(range.endMs) || range.endMs <= range.startMs) return "That part isn't in the video."
  if (trimLength(range) < MIN_TRIM_MS) return tooShortMessage()
  if (trimLength(range) > maxMs) return `Scenes can be up to ${NEW_SCENE_MAX_DURATION_MS / 60_000} minutes long. Keep less of the video.`
  return null
}

export function tooShortMessage(): string {
  return `Scenes must be at least ${NEW_SCENE_MIN_DURATION_MS / 1000} seconds long.`
}

/** Whether a trim keeps the whole video (so nothing needs cutting). */
export function isWholeVideo(range: TrimRange, durationMs: number): boolean {
  return range.startMs <= WHOLE_SLOP_MS && range.endMs >= durationMs - WHOLE_SLOP_MS
}

export function trimLength(range: TrimRange): number {
  return range.endMs - range.startMs
}

export interface TrimmedLines<T extends SceneClip> {
  clips: T[]
  /** Lines outside the trim, or left too short to dub. */
  dropped: number
  /** Lines crossing an edge, shortened to fit. */
  shortened: number
}

/** The lines as they'll be after the trim: moved to the new start, shortened at the edges, and those left out dropped. */
export function trimLines<T extends SceneClip>(clips: readonly T[], range: TrimRange): TrimmedLines<T> {
  const length = trimLength(range)
  let dropped = 0
  let shortened = 0
  const kept: T[] = []
  for (const clip of clips) {
    const startMs = Math.max(clip.startMs - range.startMs, 0)
    const endMs = Math.min(clip.endMs - range.startMs, length)
    if (endMs - startMs < MIN_KEPT_LINE_MS) {
      dropped++
      continue
    }
    const moved = clip.startMs - range.startMs
    const cut = startMs !== moved || endMs !== clip.endMs - range.startMs
    if (cut) shortened++
    kept.push({ ...clip, startMs, endMs })
  }
  return { clips: kept, dropped, shortened }
}

/** Where the thumbnail is taken from after the trim: the same frame if it's kept, else the default for the new length. */
export function trimThumbnailMs(atMs: number, range: TrimRange): number {
  if (atMs >= range.startMs && atMs < range.endMs) return atMs - range.startMs
  return defaultThumbnailMs(trimLength(range))
}

/** What a trim will do to the lines, for the editor to say before it's applied. Empty when nothing changes. */
export function describeTrimEffect(effect: Pick<TrimmedLines<SceneClip>, "dropped" | "shortened">): string {
  const parts: string[] = []
  if (effect.dropped) parts.push(`${effect.dropped} ${effect.dropped === 1 ? "line" : "lines"} outside it will be removed`)
  if (effect.shortened) parts.push(`${effect.shortened} ${effect.shortened === 1 ? "line" : "lines"} crossing an edge will be shortened`)
  return parts.length ? `${parts.join(", and ")}.` : ""
}
