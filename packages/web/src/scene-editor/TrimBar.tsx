/**
 * Picks the part of a video to keep: a bar the length of the video with a
 * handle at each end of the kept part. Used before processing (the launcher)
 * and on an open scene (the editor).
 *
 * - Drag a handle to move that edge; the video shows the frame there.
 * - Drag the kept part between the handles to move it whole, same length.
 * - Click the bar to look at that moment.
 * - A ruler under the bar marks the time, finer when zoomed.
 * - The handles are sliders for the keyboard: arrows move 0.1 s, with Shift 1 s.
 * - Start here / End here set an edge to the video's playhead.
 * - With `fineTune`, on a long video: hold a handle still and the bar zooms
 *   to a short window centred on it for precise dragging, scrolling when
 *   the handle nears either end; letting go shows the whole video again.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { Button } from "../ui"
import { CLICK_SLOP_PX, formatTime, fractionAt, msAt } from "./timeline-model"
import { canFineTune, edgePanMs, fineView, HOLD_SLOP_PX, HOLD_STILL_MS, panView, viewFraction, viewMsAt, type ZoomView } from "./fine-zoom"
import { clampTrim, formatRulerTime, rulerTicks, shiftTrim, trimLength, type TrimRange } from "./trim-model"

interface TrimBarProps {
  durationMs: number
  value: TrimRange
  onChange: (range: TrimRange) => void
  /** Show this moment in the video. */
  onSeek: (ms: number) => void
  /** The video's playhead in ms, read every frame. */
  now: () => number
  disabled?: boolean
  /** Hold a handle still to zoom in on a long video. */
  fineTune?: boolean
}

const SMALL_STEP_MS = 100
const BIG_STEP_MS = 1000
/** How long the bar takes to zoom in or out; matches the transition in editor.css. */
const ZOOM_ANIMATION_MS = 150
/** A ruler label this near an end of the bar is pinned to that end, rather than centred on its tick, so it stays on the bar. */
const RULER_EDGE_PX = 22

export function TrimBar({ durationMs, value, onChange, onSeek, now, disabled = false, fineTune = false }: TrimBarProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  /** What's being dragged: an edge, or the whole kept part. */
  const [dragging, setDragging] = useState<"start" | "end" | "move" | null>(null)
  const [trackWidth, setTrackWidth] = useState(0)
  /** The zoomed window while fine-tuning; null shows the whole video. */
  const [view, setView] = useState<ZoomView | null>(null)
  const [zooming, setZooming] = useState(false)
  /** Shown after a drag on a long video that didn't zoom, until one does. */
  const [showTip, setShowTip] = useState(false)
  const zoomable = fineTune && canFineTune(durationMs)

  // Read by the per-frame loops, which outlive a render.
  const viewRef = useRef(view)
  viewRef.current = view
  const valueRef = useRef(value)
  valueRef.current = value
  const drag = useRef({ pointerX: 0, grabOffset: 0, stillX: 0, zoomed: false })
  /** Where a drag of the kept part started, and whether it has moved enough to be a drag rather than a click. */
  const shift = useRef({ fromX: 0, from: value, moved: false })
  const holdTimer = useRef<number | undefined>(undefined)
  const zoomTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => {
    window.clearTimeout(holdTimer.current)
    window.clearTimeout(zoomTimer.current)
  }, [])

  // The ruler's spacing depends on the bar's width in pixels.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const observer = new ResizeObserver(() => setTrackWidth(track.clientWidth))
    observer.observe(track)
    setTrackWidth(track.clientWidth)
    return () => observer.disconnect()
  }, [])

  const fraction = (ms: number) => (view ? viewFraction(ms, view) : fractionAt(ms, durationMs))

  // The playhead follows the video every frame without re-rendering.
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      if (playheadRef.current) {
        const v = viewRef.current
        const f = v ? viewFraction(now(), v) : fractionAt(now(), durationMs)
        playheadRef.current.style.left = `${f * 100}%`
        playheadRef.current.style.visibility = f < 0 || f > 1 ? "hidden" : ""
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [now, durationMs])

  /** Video time under `clientX`, in the view `v`. */
  function msAtClientX(clientX: number, v: ZoomView | null): number {
    const rect = trackRef.current!.getBoundingClientRect()
    const x = clientX - rect.left
    return v ? viewMsAt(x, rect.width, v) : msAt(x, rect.width, durationMs)
  }

  function msFromPointer(e: ReactPointerEvent): number {
    return msAtClientX(e.clientX, view)
  }

  function moveEdge(edge: "start" | "end", ms: number) {
    const current = valueRef.current
    const next = clampTrim(edge === "start" ? { ...current, startMs: ms } : { ...current, endMs: ms }, durationMs, edge)
    valueRef.current = next
    onChange(next)
    onSeek(edge === "start" ? next.startMs : next.endMs)
  }

  const moveEdgeRef = useRef(moveEdge)
  moveEdgeRef.current = moveEdge

  /** Zoom in or out, animating the change. */
  function showView(next: ZoomView | null) {
    setView(next)
    setZooming(true)
    window.clearTimeout(zoomTimer.current)
    zoomTimer.current = window.setTimeout(() => setZooming(false), ZOOM_ANIMATION_MS)
  }

  /** (Re)starts the wait for a held handle to stay still. */
  function armHold(edge: "start" | "end") {
    window.clearTimeout(holdTimer.current)
    if (!zoomable || drag.current.zoomed) return
    holdTimer.current = window.setTimeout(() => {
      drag.current.zoomed = true
      setShowTip(false)
      const at = edge === "start" ? valueRef.current.startMs : valueRef.current.endMs
      const next = fineView(at, durationMs)
      // The handle moves to the middle; keep it that far from the pointer, so it doesn't jump back under it.
      const rect = trackRef.current!.getBoundingClientRect()
      drag.current.grabOffset = drag.current.pointerX - (rect.left + viewFraction(at, next) * rect.width)
      showView(next)
    }, HOLD_STILL_MS)
  }

  function onHandleDown(edge: "start" | "end", e: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    // Where on the handle it was grabbed, so dragging doesn't jump the edge to the pointer.
    const handleRect = e.currentTarget.getBoundingClientRect()
    drag.current = { pointerX: e.clientX, grabOffset: e.clientX - (handleRect.left + handleRect.width / 2), stillX: e.clientX, zoomed: false }
    setDragging(edge)
    armHold(edge)
  }

  function onHandleMove(edge: "start" | "end", e: ReactPointerEvent<HTMLButtonElement>) {
    if (dragging !== edge) return
    drag.current.pointerX = e.clientX
    if (Math.abs(e.clientX - drag.current.stillX) > HOLD_SLOP_PX) {
      drag.current.stillX = e.clientX
      armHold(edge)
    }
    moveEdge(edge, msAtClientX(e.clientX - drag.current.grabOffset, view))
  }

  function onHandleUp() {
    window.clearTimeout(holdTimer.current)
    if (zoomable && !drag.current.zoomed) setShowTip(true)
    if (view) showView(null)
    setDragging(null)
  }

  function onKeptDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    shift.current = { fromX: e.clientX, from: valueRef.current, moved: false }
    setDragging("move")
  }

  function onKeptMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragging !== "move") return
    const dx = e.clientX - shift.current.fromX
    if (!shift.current.moved && Math.abs(dx) < CLICK_SLOP_PX) return
    shift.current.moved = true
    const width = trackRef.current!.getBoundingClientRect().width
    const next = shiftTrim(shift.current.from, width > 0 ? (dx / width) * durationMs : 0, durationMs)
    valueRef.current = next
    onChange(next)
    onSeek(next.startMs)
  }

  function onKeptUp(e: ReactPointerEvent<HTMLDivElement>) {
    // A press that didn't move is a click: look at that moment, as on the rest of the bar.
    if (dragging === "move" && !shift.current.moved) onSeek(msFromPointer(e))
    setDragging(null)
  }

  function onHandleKey(edge: "start" | "end", e: KeyboardEvent) {
    const at = edge === "start" ? value.startMs : value.endMs
    const step = e.shiftKey ? BIG_STEP_MS : SMALL_STEP_MS
    const target =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? at - step
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? at + step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? durationMs
              : null
    if (target === null) return
    e.preventDefault()
    moveEdge(edge, target)
  }

  // While zoomed, the handle near or past either end of the bar scrolls the window.
  const zoomed = view !== null
  useEffect(() => {
    if (!dragging || dragging === "move" || !zoomed) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(t) {
      const elapsed = t - last
      last = t
      const v = viewRef.current
      const track = trackRef.current
      if (v && track) {
        const rect = track.getBoundingClientRect()
        const by = edgePanMs(drag.current.pointerX - drag.current.grabOffset - rect.left, rect.width, elapsed)
        if (by !== 0) {
          const next = panView(v, by, durationMs)
          if (next.fromMs !== v.fromMs) {
            viewRef.current = next
            setView(next)
            moveEdgeRef.current(dragging, msAtClientX(drag.current.pointerX - drag.current.grabOffset, next))
          }
        }
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
    // msAtClientX reads only the track and durationMs; the loop restarts only when a drag or zoom starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, zoomed, durationMs])

  const handle = (edge: "start" | "end") => {
    const at = edge === "start" ? value.startMs : value.endMs
    const f = fraction(at)
    return (
      <button
        type="button"
        className={`ed-trim-handle is-${edge}${dragging === edge ? " is-dragging" : ""}`}
        style={{ left: `${f * 100}%`, visibility: f < 0 || f > 1 ? "hidden" : undefined }}
        title={zoomable ? "Drag to move · hold still to fine-tune" : undefined}
        role="slider"
        aria-label={edge === "start" ? "Start of the part kept" : "End of the part kept"}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs)}
        aria-valuenow={at}
        aria-valuetext={formatTime(at)}
        disabled={disabled}
        onPointerDown={(e) => onHandleDown(edge, e)}
        onPointerMove={(e) => onHandleMove(edge, e)}
        onPointerUp={onHandleUp}
        onPointerCancel={onHandleUp}
        onKeyDown={(e) => onHandleKey(edge, e)}
      />
    )
  }

  const clamp01 = (f: number) => Math.min(Math.max(f, 0), 1)
  const left = clamp01(fraction(value.startMs)) * 100
  const right = clamp01(fraction(value.endMs)) * 100
  const ruler = rulerTicks(view ?? { fromMs: 0, toMs: durationMs }, trackWidth)

  return (
    <div className={`ed-trim${disabled ? " is-disabled" : ""}`}>
      <div
        ref={trackRef}
        className={`ed-trim-track${view ? " is-zoomed" : ""}${zooming ? " is-zooming" : ""}`}
        onPointerDown={(e) => {
          if (!disabled) onSeek(msFromPointer(e))
        }}
      >
        {/* Each cut part spans the whole bar, clipped to its side, so the stripes stay put as the handles move. */}
        <div className="ed-trim-cut" style={{ clipPath: `inset(0 ${100 - left}% 0 0 round 4px)` }} />
        <div
          className={`ed-trim-kept${dragging === "move" ? " is-moving" : ""}`}
          style={{ left: `${left}%`, width: `${right - left}%` }}
          title={disabled ? undefined : "Drag to move the part kept"}
          onPointerDown={onKeptDown}
          onPointerMove={onKeptMove}
          onPointerUp={onKeptUp}
          onPointerCancel={() => setDragging(null)}
        />
        <div className="ed-trim-cut" style={{ clipPath: `inset(0 0 0 ${right}% round 4px)` }} />
        <div ref={playheadRef} className="ed-trim-playhead" aria-hidden="true" />
        {view && (
          <div className="ed-trim-window" aria-live="polite">
            Fine-tuning · release to zoom out
          </div>
        )}
        {handle("start")}
        {handle("end")}
      </div>
      <div className="ed-trim-ruler" aria-hidden="true">
        {ruler.ticks.map(({ ms, major }) => {
          const f = fraction(ms)
          const x = f * trackWidth
          const pin = x < RULER_EDGE_PX ? " is-at-start" : x > trackWidth - RULER_EDGE_PX ? " is-at-end" : ""
          return (
            <div key={ms} className={`ed-trim-rule${major ? " is-major" : ""}`} style={{ left: `${f * 100}%` }}>
              {major && <span className={`ed-trim-rule-label${pin}`}>{formatRulerTime(ms, ruler.stepMs)}</span>}
            </div>
          )
        })}
      </div>
      <div className="ed-trim-row">
        <span className="ed-trim-edge">
          <span className="ed-trim-label">Start</span>
          <span className="ed-trim-time">{formatTime(value.startMs)}</span>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => moveEdge("start", now())} title="Start the part kept at the video's playhead">
            Start here
          </Button>
        </span>
        <span className="ed-trim-length">
          {showTip && <span className="ed-trim-tip">Tip: hold a handle still to fine-tune. </span>}
          Keeping <strong>{formatTime(trimLength(value))}</strong> of {formatTime(durationMs)}
        </span>
        <span className="ed-trim-edge is-end">
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => moveEdge("end", now())} title="End the part kept at the video's playhead">
            End here
          </Button>
          <span className="ed-trim-label">End</span>
          <span className="ed-trim-time">{formatTime(value.endMs)}</span>
        </span>
      </div>
    </div>
  )
}
