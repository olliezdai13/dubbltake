/**
 * Small hooks shared by the scene editor's bars: the trim bar, the scene
 * timeline and the line editor's close-up.
 */

import { useEffect, useState, type RefObject } from "react"
import { viewFraction, type ZoomView } from "./fine-zoom"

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
 */
export function usePlayhead(ref: RefObject<HTMLElement | null>, now: () => number, viewRef: RefObject<ZoomView>) {
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const el = ref.current
      if (el) {
        const f = viewFraction(now(), viewRef.current)
        el.style.left = `${f * 100}%`
        el.style.visibility = f < 0 || f > 1 ? "hidden" : ""
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [ref, now, viewRef])
}
