/**
 * The time ruler under the trim bar and over the scene timeline: ticks at a
 * spacing that fits the bar's width, finer the less of the video it shows,
 * each labelled one with its time. Pure, so it's tested.
 */

import type { ZoomView } from "./fine-zoom"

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
export function rulerTicks(view: ZoomView, widthPx: number): Ruler {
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

/**
 * How a ruler label at `x` pixels on a bar `width` wide sits: centred on its
 * tick, or pinned to the bar's end when it's within `edgePx` of it, so it
 * never hangs off the bar.
 */
export function rulerPin(x: number, width: number, edgePx: number): "start" | "end" | null {
  if (x < edgePx) return "start"
  if (x > width - edgePx) return "end"
  return null
}
