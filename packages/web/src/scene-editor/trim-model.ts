/**
 * Trimming a scene to the part worth keeping, before it's processed (the
 * launcher) or once it's open (the editor). Pure, so the rules are tested:
 *
 * - A trim is a start and end in the video, at least MIN_TRIM_MS apart and no
 *   longer than a scene may be.
 * - After a trim the scene starts at 0: lines move back by the trim's start.
 *   A line crossing an edge is shortened to fit; one left shorter than
 *   MIN_KEPT_LINE_MS, or outside the trim altogether, is dropped.
 */

import { defaultThumbnailMs, SCENE_LIMITS, type SceneClip } from "@dubbltake/shared"

export interface TrimRange {
  startMs: number
  endMs: number
}

/** The shortest a trimmed scene can be. */
export const MIN_TRIM_MS = 2000
/** A line cut shorter than this by a trim is dropped: there's nothing left to dub. */
export const MIN_KEPT_LINE_MS = 300
/** The longest trim: a second under the scene limit, as a cut video can run a few frames long. */
export const MAX_TRIM_MS = SCENE_LIMITS.maxDurationMs - 1000
/** Ranges this close to the whole video count as untrimmed, so nothing is cut for a rounding slip. */
const WHOLE_SLOP_MS = 50

/** The whole video, or its first MAX_TRIM_MS if it's longer than a scene may be. */
export function initialTrim(durationMs: number, maxMs = MAX_TRIM_MS): TrimRange {
  return { startMs: 0, endMs: Math.max(0, Math.round(Math.min(durationMs, maxMs))) }
}

/**
 * `range` made valid for a video `durationMs` long: inside it, at least
 * MIN_TRIM_MS (or the whole video, if shorter) and at most `maxMs`. `moved`
 * says which edge the user is dragging, so that's the one that gives way.
 */
export function clampTrim(range: TrimRange, durationMs: number, moved: "start" | "end" = "end", maxMs = MAX_TRIM_MS): TrimRange {
  const total = Math.max(0, Math.round(durationMs))
  const min = Math.min(MIN_TRIM_MS, total)
  const max = Math.max(min, Math.min(maxMs, total))
  const within = (ms: number) => Math.min(Math.max(Math.round(Number.isFinite(ms) ? ms : 0), 0), total)
  let startMs = within(range.startMs)
  let endMs = within(range.endMs)
  if (moved === "start") {
    startMs = Math.min(Math.max(startMs, endMs - max), endMs - min)
    if (startMs < 0) [startMs, endMs] = [0, min]
  } else {
    endMs = Math.max(Math.min(endMs, startMs + max), startMs + min)
    if (endMs > total) [startMs, endMs] = [total - min, total]
  }
  return { startMs, endMs }
}

/** `range` moved by `byMs` as a whole, keeping its length and staying inside the video. */
export function shiftTrim(range: TrimRange, byMs: number, durationMs: number): TrimRange {
  const length = trimLength(range)
  const startMs = Math.round(Math.min(Math.max(range.startMs + byMs, 0), Math.max(0, durationMs - length)))
  return { startMs, endMs: startMs + length }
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

/*
 * Fine-tuning a handle on a long video. Holding a handle still zooms the
 * bar to a FINE_WINDOW_MS window around it, keeping the handle where it is
 * on screen; with the pointer near or past either end of the bar the window
 * scrolls that way. Letting go shows the whole video again.
 */

/** The part of the video the bar shows. */
export interface TrimView {
  fromMs: number
  toMs: number
}

/** How much of the video the bar shows while fine-tuning. */
export const FINE_WINDOW_MS = 20_000
/** Videos shorter than this are fine enough on the whole bar, so holding a handle doesn't zoom. */
export const FINE_TUNE_MIN_MS = 60_000
/** How long a held handle stays still before the bar zooms. */
export const HOLD_STILL_MS = 1500
/** A held handle moving less than this many pixels counts as still. */
export const HOLD_SLOP_PX = 4
/** How near an end of the bar the pointer scrolls the zoomed window. */
export const EDGE_ZONE_PX = 30
/** How fast the window scrolls with the pointer at the very end of the bar, in video ms per second. */
export const EDGE_PAN_MS_PER_S = 5_000
/** Past the end of the bar the scrolling speeds up, to at most this many times EDGE_PAN_MS_PER_S. */
const EDGE_PAN_MAX_FACTOR = 3

export function wholeView(durationMs: number): TrimView {
  return { fromMs: 0, toMs: Math.max(0, durationMs) }
}

export function canFineTune(durationMs: number): boolean {
  return durationMs >= FINE_TUNE_MIN_MS
}

/**
 * The fine-tuning window around `atMs`, placed so `atMs` stays at the same
 * spot on the bar as on the whole-video bar: no jump when zooming in.
 */
export function fineView(atMs: number, durationMs: number): TrimView {
  if (durationMs <= FINE_WINDOW_MS) return wholeView(durationMs)
  const at = Math.min(Math.max(atMs, 0), durationMs)
  const fromMs = (at / durationMs) * (durationMs - FINE_WINDOW_MS)
  return { fromMs, toMs: fromMs + FINE_WINDOW_MS }
}

/** Video time at `x` pixels across a bar `width` pixels wide showing `view`. */
export function viewMsAt(x: number, width: number, view: TrimView): number {
  if (width <= 0) return view.fromMs
  const ms = view.fromMs + (x / width) * (view.toMs - view.fromMs)
  return Math.min(Math.max(ms, view.fromMs), view.toMs)
}

/** Where `ms` sits across a bar showing `view`, from 0 to 1 (outside that when it's off the bar). */
export function viewFraction(ms: number, view: TrimView): number {
  const span = view.toMs - view.fromMs
  return span > 0 ? (ms - view.fromMs) / span : 0
}

/**
 * How far the zoomed window scrolls in `elapsedMs` with the pointer at `x`
 * on a bar `width` pixels wide: negative towards the start, 0 away from the
 * ends. Faster the nearer the end, and faster still past it.
 */
export function edgePanMs(x: number, width: number, elapsedMs: number): number {
  const depth = x < EDGE_ZONE_PX ? (x - EDGE_ZONE_PX) / EDGE_ZONE_PX : x > width - EDGE_ZONE_PX ? (x - (width - EDGE_ZONE_PX)) / EDGE_ZONE_PX : 0
  const factor = Math.max(-EDGE_PAN_MAX_FACTOR, Math.min(EDGE_PAN_MAX_FACTOR, depth))
  return (factor * EDGE_PAN_MS_PER_S * elapsedMs) / 1000
}

/** `view` scrolled by `byMs`, kept inside the video. */
export function panView(view: TrimView, byMs: number, durationMs: number): TrimView {
  const span = view.toMs - view.fromMs
  const fromMs = Math.min(Math.max(view.fromMs + byMs, 0), Math.max(0, durationMs - span))
  return { fromMs, toMs: fromMs + span }
}

/** Ruler steps, as [labelled tick, small tick] in ms: the finest whose labels fit is used. */
const RULER_STEPS: readonly (readonly [number, number])[] = [
  [100, 20],
  [200, 50],
  [500, 100],
  [1_000, 200],
  [2_000, 500],
  [5_000, 1_000],
  [10_000, 2_000],
  [15_000, 5_000],
  [30_000, 5_000],
  [60_000, 10_000],
  [120_000, 30_000],
  [300_000, 60_000],
  [600_000, 120_000],
  [900_000, 300_000],
  [1_800_000, 300_000],
  [3_600_000, 600_000],
]
/** Labelled ticks on the ruler are at least this many pixels apart, so their times never crowd. */
export const RULER_LABEL_GAP_PX = 64

export interface RulerTick {
  ms: number
  /** A labelled tick; the rest are small ticks between them. */
  major: boolean
}

export interface Ruler {
  /** Ms between labelled ticks; decides how precisely they're labelled. */
  stepMs: number
  ticks: RulerTick[]
}

/** The ruler under a bar `widthPx` wide showing `view`: finer the less of the video it shows. */
export function rulerTicks(view: TrimView, widthPx: number): Ruler {
  const span = view.toMs - view.fromMs
  if (span <= 0 || widthPx <= 0) return { stepMs: RULER_STEPS[0][0], ticks: [] }
  const msPerPx = span / widthPx
  const [stepMs, minorMs] = RULER_STEPS.find(([step]) => step / msPerPx >= RULER_LABEL_GAP_PX) ?? RULER_STEPS[RULER_STEPS.length - 1]
  const perMajor = Math.round(stepMs / minorMs)
  const ticks: RulerTick[] = []
  for (let i = Math.ceil(view.fromMs / minorMs - 1e-9); i * minorMs <= view.toMs + 1e-9; i++) {
    ticks.push({ ms: i * minorMs || 0, major: i % perMajor === 0 })
  }
  return { stepMs, ticks }
}

/** A ruler label: minutes and seconds, with tenths when the labels are under a second apart, and hours on very long videos. */
export function formatRulerTime(ms: number, stepMs: number): string {
  const tenths = stepMs < 1000
  const total = Math.max(0, Math.round(ms / 100))
  const hours = Math.floor(total / 36_000)
  const minutes = Math.floor((total % 36_000) / 600)
  const seconds = Math.floor((total % 600) / 10)
  const ss = `${String(seconds).padStart(2, "0")}${tenths ? `.${total % 10}` : ""}`
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`
}
