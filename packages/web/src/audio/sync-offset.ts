/**
 * Sync calibration (the last step of the mic setup wizard): on speakers,
 * the device plays a few clicks and hears them back through its mic; on
 * headphones, where the mic can't hear them, the player claps along to a
 * steady beat instead, which lands at the same delay plus their own timing. How late they land,
 * beyond the latency the browser reports, becomes this device's offset for
 * every take (RecordOptions.manualOffsetMs). Browsers under-report their
 * audio delay, the mic's especially, so takes otherwise land a little late.
 * The maths are here; sync-measure.ts plays and records, for the mic
 * setup wizard (mic-setup/).
 */

import { median, type EchoWindow } from "./click-echo"

/** The clicks, in seconds from the first. */
export const CALIBRATION_CLICKS = [0, 0.3, 0.6, 0.9, 1.2]

/**
 * Where each click's echo is looked for, around where the reported latency
 * puts it. Shorter than the gap between clicks, so one click's echo is never
 * taken for another's: a delay past the window (Bluetooth can be) leaves the
 * first click unheard, and the result is thrown away.
 */
export const CALIBRATION_WINDOW: EchoWindow = { beforeSec: 0.04, afterSec: 0.25 }

/** Clicks heard on fewer than this, or further apart than this, don't make a result. */
const MIN_HEARD = 3
const MAX_SPREAD_SEC = 0.005

/**
 * The offset in ms from how late each click landed, in seconds (null where
 * it wasn't heard), or null if the result can't be trusted.
 */
export function calibrationOffsetMs(lateBySec: readonly (number | null)[]): number | null {
  // The first click has none before it to be mistaken for, so it has to be heard.
  if (lateBySec[0] === null || lateBySec[0] === undefined) return null
  const heard = lateBySec.filter((s): s is number => s !== null)
  if (heard.length < MIN_HEARD) return null
  const mid = median(heard) ?? 0
  // A real echo lands at the same delay every time; scattered ones were other sounds.
  const spread = median(heard.map((s) => Math.abs(s - mid))) ?? 0
  return spread > MAX_SPREAD_SEC ? null : Math.round(mid * 1000)
}

/** The headphones beat: one every 0.6 s (100 a minute), in seconds from the first. */
export const CLAP_BEAT_SEC = 0.6
/** Beats to listen to before clapping, to catch the tempo. */
export const CLAP_COUNT_IN = 4
/** Beats to clap on. Several, so one early or late clap doesn't move the result. */
export const CLAP_BEATS_TO_CLAP = 8
export const CLAP_BEATS: readonly number[] = Array.from({ length: CLAP_COUNT_IN + CLAP_BEATS_TO_CLAP }, (_, i) => i * CLAP_BEAT_SEC)
/** The beats whose claps are measured: every one after the count-in. */
export const CLAP_MEASURED: readonly number[] = CLAP_BEATS.slice(CLAP_COUNT_IN)

/**
 * Where each clap is looked for: a person can clap a little early as well
 * as late, and a Bluetooth delay can be long. Together just under a beat
 * long, so a clap is never counted for the next beat.
 */
export const CLAP_WINDOW: EchoWindow = { beforeSec: 0.22, afterSec: 0.36 }

/** Claps caught on fewer than this many beats, or further apart than this, don't make a result. */
const MIN_CLAPS = 5
const MAX_CLAP_SPREAD_SEC = 0.04

/**
 * The offset in ms from how late each clap landed against its beat, in
 * seconds (null where none was heard), or null if the claps weren't steady
 * enough to trust. The median, so a stray early or late clap doesn't count.
 */
export function clapOffsetMs(lateBySec: readonly (number | null)[]): number | null {
  const heard = lateBySec.filter((s): s is number => s !== null)
  if (heard.length < MIN_CLAPS) return null
  const mid = median(heard) ?? 0
  const spread = median(heard.map((s) => Math.abs(s - mid))) ?? 0
  return spread > MAX_CLAP_SPREAD_SEC ? null : Math.round(mid * 1000)
}

const STORAGE_KEY = "dt-sync-offset-ms"

/**
 * The most a take can be moved earlier, in ms: the top of the Latency correction slider.
 * Calibrated offsets fall well inside it. Sound only ever arrives late,
 * never early, so the offset is never below 0.
 */
export const SYNC_OFFSET_MAX_MS = 300

export function clampSyncOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  return Math.round(Math.min(SYNC_OFFSET_MAX_MS, Math.max(0, ms)))
}

/**
 * The offset a device gets until it's measured, or when measuring fails:
 * a typical amount browsers under-report their audio delay by, so takes on
 * an unmeasured device still land close.
 */
export const DEFAULT_SYNC_OFFSET_MS = 40

/** The offset set during this visit, so it holds even where storage is blocked. */
let current: number | null = null
const listeners = new Set<(ms: number) => void>()

/** This device's offset, or the typical one until it's measured. Saved in this browser, never sent anywhere. */
export function loadSyncOffsetMs(): number {
  if (current !== null) return current
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === null ? DEFAULT_SYNC_OFFSET_MS : clampSyncOffsetMs(Number(saved))
  } catch {
    return DEFAULT_SYNC_OFFSET_MS
  }
}

/** Saves this device's offset; null forgets it, going back to the typical one. */
export function saveSyncOffsetMs(ms: number | null): void {
  current = ms === null ? DEFAULT_SYNC_OFFSET_MS : clampSyncOffsetMs(ms)
  try {
    if (ms === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, String(current))
  } catch {
    // Storage blocked: the offset lasts until the page closes.
  }
  for (const listener of listeners) listener(current)
}

/** Calls `listener` with each new offset saved, until the returned function is called. */
export function onSyncOffsetChange(listener: (ms: number) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
