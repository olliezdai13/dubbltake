/**
 * Fine-tuning a dragged edge, shared by the trim bar, the scene timeline
 * and the line editor's close-up (the maths is in fine-zoom.ts):
 *
 * - Hold the edge still for HOLD_STILL_MS (moving less than HOLD_SLOP_PX)
 *   and the bar zooms to a `windowMs` window centred on it.
 * - From then on the edge keeps its distance from the pointer, so it
 *   follows the pointer's movement rather than jumping back under it.
 * - With the edge near or past either end of the bar, the window scrolls.
 * - Letting go shows `baseView` again.
 */

import { useEffect, useRef, useState, type RefObject } from "react"
import { edgePanMs, fineView, HOLD_SLOP_PX, HOLD_STILL_MS, panView, viewFraction, viewMsAt, type ZoomView } from "./fine-zoom"

/** How long the bar takes to zoom in or out; editor.css's --ed-zoom-ms is the same. */
export const ZOOM_ANIMATION_MS = 150
/** The longest frame the scrolling counts, so a stall doesn't jump the window. */
const MAX_FRAME_MS = 50

interface FineZoomOptions {
  /** The bar: pointer positions are read across it. */
  trackRef: RefObject<HTMLElement | null>
  /** What the bar shows when it isn't zoomed. */
  baseView: ZoomView
  durationMs: number
  windowMs: number
  /** Whether holding still may zoom: only when the bar shows well more than the window. */
  canZoom: boolean
  /** The window scrolled under a held pointer: move the edge to `ms`. */
  onPan: (ms: number) => void
}

interface Hold {
  pointerX: number
  /** Where the pointer last moved more than HOLD_SLOP_PX from. */
  stillX: number
  /** How far the edge sits from the pointer, in pixels. */
  offsetX: number
  zoomed: boolean
  /** The edge's time now, for centring the window on it. */
  edgeMs: () => number
}

export function useFineZoom({ trackRef, baseView, durationMs, windowMs, canZoom, onPan }: FineZoomOptions) {
  const [zoom, setZoom] = useState<ZoomView | null>(null)
  const [zooming, setZooming] = useState(false)
  const view = zoom ?? baseView

  /** What the bar shows: set as soon as it changes, so pointer events between renders read the right one. */
  const viewRef = useRef(view)
  const latest = useRef({ baseView, canZoom, onPan })
  useEffect(() => {
    viewRef.current = view
    latest.current = { baseView, canZoom, onPan }
  })
  const hold = useRef<Hold | null>(null)
  const holdTimer = useRef<number | undefined>(undefined)
  const animTimer = useRef<number | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current)
      window.clearTimeout(animTimer.current)
    },
    [],
  )

  function trackRect(): DOMRect {
    return trackRef.current!.getBoundingClientRect()
  }

  /** Time at `clientX` across the bar, in the view `v` (what it shows now, by default). */
  function msAt(clientX: number, v: ZoomView = viewRef.current): number {
    const rect = trackRect()
    return viewMsAt(clientX - rect.left, rect.width, v)
  }

  function show(next: ZoomView | null) {
    viewRef.current = next ?? latest.current.baseView
    setZoom(next)
    setZooming(true)
    window.clearTimeout(animTimer.current)
    animTimer.current = window.setTimeout(() => setZooming(false), ZOOM_ANIMATION_MS)
  }

  /** (Re)starts the wait for the held edge to stay still. */
  function arm() {
    window.clearTimeout(holdTimer.current)
    const h = hold.current
    if (!h || h.zoomed || !latest.current.canZoom) return
    holdTimer.current = window.setTimeout(() => {
      const current = hold.current
      if (!current) return
      current.zoomed = true
      const atMs = current.edgeMs()
      const next = fineView(atMs, durationMs, windowMs)
      const rect = trackRect()
      current.offsetX = current.pointerX - (rect.left + viewFraction(atMs, next) * rect.width)
      show(next)
    }, HOLD_STILL_MS)
  }

  /** An edge was grabbed `offsetX` pixels from the pointer. */
  function begin(pointerX: number, offsetX: number, edgeMs: () => number) {
    hold.current = { pointerX, stillX: pointerX, offsetX, zoomed: false, edgeMs }
    arm()
  }

  /** The pointer moved: returns the time to move the edge to. */
  function move(pointerX: number): number {
    const h = hold.current
    if (!h) return msAt(pointerX)
    h.pointerX = pointerX
    if (Math.abs(pointerX - h.stillX) > HOLD_SLOP_PX) {
      h.stillX = pointerX
      arm()
    }
    return msAt(pointerX - h.offsetX)
  }

  /** The edge was let go. Returns whether the bar had zoomed. */
  function end(): boolean {
    window.clearTimeout(holdTimer.current)
    const zoomed = hold.current?.zoomed ?? false
    hold.current = null
    if (zoomed) show(null)
    return zoomed
  }

  // While zoomed, the edge near or past either end of the bar scrolls the window.
  const zoomed = zoom !== null
  useEffect(() => {
    if (!zoomed) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(t) {
      const elapsed = Math.min(t - last, MAX_FRAME_MS)
      last = t
      const h = hold.current
      const track = trackRef.current
      if (h && track) {
        const rect = track.getBoundingClientRect()
        const by = edgePanMs(h.pointerX - h.offsetX - rect.left, rect.width, elapsed, windowMs)
        const v = viewRef.current
        if (by !== 0) {
          const next = panView(v, by, durationMs)
          if (next.fromMs !== v.fromMs) {
            viewRef.current = next
            setZoom(next)
            latest.current.onPan(viewMsAt(h.pointerX - h.offsetX - rect.left, rect.width, next))
          }
        }
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [zoomed, trackRef, durationMs, windowMs])

  return { view, viewRef, zoomed, zooming, msAt, begin, move, end }
}
