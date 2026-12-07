/**
 * Sounds found in a recording by where they start: a click track, and how
 * far from where they should be the clicks (or anything else sharp, like a
 * clap) land. Used by mic setup's clap-along sync (sync-measure.ts); sounds known exactly ahead, like the
 * speaker sync's chimes, are found by matched-filter.ts instead. Kept free
 * of Web Audio so it can be tested.
 */

/** A short, loud, broadband click, so its start is easy to find in a recording. */
const CLICK_SEC = 0.002
const CLICK_LEVEL = 0.8

/** Writes a click into `samples` at each time given, in seconds. */
export function writeClicks(samples: Float32Array, rate: number, at: readonly number[]): void {
  const length = Math.max(1, Math.round(CLICK_SEC * rate))
  for (const time of at) {
    const from = Math.round(time * rate)
    for (let i = 0; i < length && from + i < samples.length; i++) samples[from + i] = i % 2 ? -CLICK_LEVEL : CLICK_LEVEL
  }
}

/** Where around each click its echo is looked for, in seconds. */
export interface EchoWindow {
  beforeSec: number
  afterSec: number
}

const DEFAULT_WINDOW: EchoWindow = { beforeSec: 0.15, afterSec: 0.35 }
/** An echo has to start at least this far into its window, after quiet. */
const QUIET_LEAD_SEC = 0.02

/**
 * How late each click lands in a take, in seconds (negative if early), or
 * null where the mic didn't clearly hear it. `takeStart` is the scene time
 * of the take's first sample; `clicks` are scene times. The search windows
 * must not overlap: clicks should be further apart than a window is long.
 */
export function clickOffsets(
  take: Float32Array,
  rate: number,
  takeStart: number,
  clicks: readonly number[],
  search: EchoWindow = DEFAULT_WINDOW,
): (number | null)[] {
  const noise = noiseFloor(take)
  return clicks.map((click) => {
    const expected = (click - takeStart) * rate
    const from = Math.max(0, Math.round(expected - search.beforeSec * rate))
    const to = Math.min(take.length, Math.round(expected + search.afterSec * rate))
    let peak = 0
    for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(take[i]))
    if (peak < Math.max(0.01, 8 * noise)) return null
    // The start of the echo: the first sample well above the quiet, a fraction of the way to the peak.
    const threshold = Math.max(0.25 * peak, 4 * noise)
    for (let i = from; i < to; i++) {
      if (Math.abs(take[i]) < threshold) continue
      // Loud from the window's very start is noise or another sound, not this click's echo starting.
      return i - from < QUIET_LEAD_SEC * rate ? null : (i - expected) / rate
    }
    return null
  })
}

/** The typical quiet level: the median of a sparse sample of absolute values. */
function noiseFloor(samples: Float32Array): number {
  const picks: number[] = []
  for (let i = 0; i < samples.length; i += 16) picks.push(Math.abs(samples[i]))
  return median(picks) ?? 0
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
