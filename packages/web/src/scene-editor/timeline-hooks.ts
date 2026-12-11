/**
 * Small hooks shared by the scene editor's bars: the trim bar, the scene
 * timeline and the line editor's close-up.
 */

import { useEffect, useState, type RefObject } from "react"
import { viewFraction, type ZoomView } from "./fine-zoom"
import { formatMinSec } from "./timeline-model"

/** A playhead label this near an end of the bar is pinned to that end, rather than centred, so it stays over the bar. */
const LABEL_EDGE_PX = 20

/** The element's width in CSS pixels, kept up to date as it resizes. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * Moves the playhead element to `now()` every frame, without re-rendering,
 * placed in whatever `viewRef` shows then and hidden when it's outside it.
 * With `labelRef`, that element shows the time (min:sec), centred on the
 * playhead and pinned at the bar's ends.
 */
export function usePlayhead(ref: RefObject<HTMLElement | null>, now: () => number, viewRef: RefObject<ZoomView>, labelRef?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const el = ref.current
      if (el) {
        const ms = now()
        const f = viewFraction(ms, viewRef.current)
        el.style.left = `${f * 100}%`
        el.style.visibility = f < 0 || f > 1 ? "hidden" : ""
        const label = labelRef?.current
        if (label) {
          const text = formatMinSec(ms)
          if (label.textContent !== text) label.textContent = text
          const x = f * (el.parentElement?.clientWidth ?? 0)
          const width = el.parentElement?.clientWidth ?? 0
          label.style.transform = x < LABEL_EDGE_PX ? "translateX(-1px)" : x > width - LABEL_EDGE_PX ? "translateX(calc(-100% + 1px))" : "translateX(-50%)"
        }
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [ref, now, viewRef, labelRef])
}
