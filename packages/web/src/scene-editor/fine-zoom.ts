/**
 * Fine-tuning an edge on a long video or scene, for the trim bar and the
 * scene timeline. Holding a dragged edge still zooms the bar to a
 * FINE_WINDOW_MS window centred on it; from then on the edge follows the
 * pointer's movement rather than its position, so it doesn't jump back
 * under the pointer. With the edge near or past either end of the bar the
 * window scrolls that way. Letting go shows the whole length again. Pure, so it's tested.
 */

/** The part of the video the bar shows. */
export interface ZoomView {
  fromMs: number
  toMs: number
}

/** How much of the video the trim bar and the scene timeline show while fine-tuning. */
export const FINE_WINDOW_MS = 20_000
/** How much the line editor's close-up shows while fine-tuning: it starts closer, so it zooms closer. */
export const LINE_FINE_WINDOW_MS = 3_000
/** Videos shorter than this are fine enough on the whole bar, so holding a handle doesn't zoom. */
export const FINE_TUNE_MIN_MS = 60_000
/** How long a held handle stays still before the bar zooms. */
export const HOLD_STILL_MS = 1500
/** A held handle moving less than this many pixels counts as still. */
export const HOLD_SLOP_PX = 4
/** How near an end of the bar the pointer scrolls the zoomed window. */
export const EDGE_ZONE_PX = 30
/** How fast the window scrolls with the edge at the very end of the bar, in windows per second. */
export const EDGE_PAN_WINDOWS_PER_S = 0.25
/** Past the end of the bar the scrolling speeds up, to at most this many times its speed at the end. */
const EDGE_PAN_MAX_FACTOR = 3

export function wholeView(durationMs: number): ZoomView {
  return { fromMs: 0, toMs: Math.max(0, durationMs) }
}

export function canFineTune(durationMs: number): boolean {
  return durationMs >= FINE_TUNE_MIN_MS
}

/**
 * The fine-tuning window centred on `atMs`, so there's as much room to
 * either side; near the start or end it stops at that end instead.
 */
export function fineView(atMs: number, durationMs: number, windowMs = FINE_WINDOW_MS): ZoomView {
  if (durationMs <= windowMs) return wholeView(durationMs)
  const fromMs = Math.min(Math.max(atMs - windowMs / 2, 0), durationMs - windowMs)
  return { fromMs, toMs: fromMs + windowMs }
}

/** Video time at `x` pixels across a bar `width` pixels wide showing `view`. */
export function viewMsAt(x: number, width: number, view: ZoomView): number {
  if (width <= 0) return view.fromMs
  const ms = view.fromMs + (x / width) * (view.toMs - view.fromMs)
  return Math.min(Math.max(ms, view.fromMs), view.toMs)
}

/** Where `ms` sits across a bar showing `view`, from 0 to 1 (outside that when it's off the bar). */
export function viewFraction(ms: number, view: ZoomView): number {
  const span = view.toMs - view.fromMs
  return span > 0 ? (ms - view.fromMs) / span : 0
}

/**
 * How far a zoomed window `windowMs` long scrolls in `elapsedMs` with the
 * edge at `x` on a bar `width` pixels wide: negative towards the start, 0
 * away from the ends. Faster the nearer the end, and faster still past it.
 */
export function edgePanMs(x: number, width: number, elapsedMs: number, windowMs = FINE_WINDOW_MS): number {
  const depth = x < EDGE_ZONE_PX ? (x - EDGE_ZONE_PX) / EDGE_ZONE_PX : x > width - EDGE_ZONE_PX ? (x - (width - EDGE_ZONE_PX)) / EDGE_ZONE_PX : 0
  const factor = Math.max(-EDGE_PAN_MAX_FACTOR, Math.min(EDGE_PAN_MAX_FACTOR, depth))
  return (factor * EDGE_PAN_WINDOWS_PER_S * windowMs * elapsedMs) / 1000
}

/** `view` scrolled by `byMs`, kept inside the video. */
export function panView(view: ZoomView, byMs: number, durationMs: number): ZoomView {
  const span = view.toMs - view.fromMs
  const fromMs = Math.min(Math.max(view.fromMs + byMs, 0), Math.max(0, durationMs - span))
  return { fromMs, toMs: fromMs + span }
}
