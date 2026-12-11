/**
 * Picks the part of a video to keep: a bar the length of the video with a
 * handle at each end of the kept part. Used before processing (the launcher)
 * and on an open scene (the editor).
 *
 * - Drag a handle to move that edge; the video shows the frame there. With
 *   the part kept as long as a scene may be, dragging a handle outward
 *   moves the whole part (when zoomed, the scrolling window carries it).
 * - Drag the kept part between the handles to move it whole, same length.
 * - Click the bar to look at that moment.
 * - A ruler under the bar marks the time, finer when zoomed.
 * - The handles are sliders for the keyboard: arrows move 0.1 s, with Shift 1 s.
 * - The playhead's time shows above it; under the bar, the edges' times and
 *   how long the scene will be.
 * - With `fineTune`, on a long video: hold a handle still and the bar zooms
 *   to a short window centred on it for precise dragging, scrolling when
 *   the handle nears either end; letting go shows the whole video again.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { canFineTune, FINE_WINDOW_MS, viewFraction } from "./fine-zoom"
import { formatRulerTime, rulerPin, rulerTicks } from "./ruler"
import { useElementWidth, usePlayhead } from "./timeline-hooks"
import { CLICK_SLOP_PX, formatMinSec, formatTime } from "./timeline-model"
import { clampTrim, shiftTrim, trimLength, type TrimRange } from "./trim-model"
import { useFineZoom } from "./use-fine-zoom"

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

/** How long the fine-tuning tip stays up, and how many times a bar shows it. */
const TIP_MS = 4000
const TIP_TIMES = 3
const SMALL_STEP_MS = 100
const BIG_STEP_MS = 1000
/** A ruler label this near an end of the bar is pinned to that end, rather than centred on its tick, so it stays on the bar. */
const RULER_EDGE_PX = 22

export function TrimBar({ durationMs, value, onChange, onSeek, now, disabled = false, fineTune = false }: TrimBarProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const playheadLabelRef = useRef<HTMLDivElement>(null)
  /** What's being dragged: an edge, or the whole kept part. */
  const [dragging, setDragging] = useState<"start" | "end" | "move" | null>(null)
  const trackWidth = useElementWidth(trackRef)
  /** A pop-up after a drag on a long video that didn't zoom: a few times, and never once one has. */
  const [showTip, setShowTip] = useState(false)
  const tip = useRef({ shown: 0, zoomed: false, timer: undefined as number | undefined })
  useEffect(() => () => window.clearTimeout(tip.current.timer), [])
  const zoomable = fineTune && canFineTune(durationMs)

  /** The trim as last set, read between renders while dragging. */
  const valueRef = useRef(value)
  useEffect(() => {
    valueRef.current = value
  })
  /** Where a drag of the kept part started, and whether it has moved enough to be a drag rather than a click. */
  const shift = useRef({ fromX: 0, from: value, moved: false })

  const fine = useFineZoom({
    trackRef,
    baseView: { fromMs: 0, toMs: durationMs },
    durationMs,
    windowMs: FINE_WINDOW_MS,
    canZoom: zoomable,
    onPan: (ms) => {
      if (dragging === "start" || dragging === "end") moveEdge(dragging, ms)
    },
  })
  const { view } = fine
  const fraction = (ms: number) => viewFraction(ms, view)
  usePlayhead(playheadRef, now, fine.viewRef, playheadLabelRef)

  function moveEdge(edge: "start" | "end", ms: number) {
    const current = valueRef.current
    const next = clampTrim(edge === "start" ? { ...current, startMs: ms } : { ...current, endMs: ms }, durationMs, edge)
    valueRef.current = next
    onChange(next)
    onSeek(edge === "start" ? next.startMs : next.endMs)
  }

  function onHandleDown(edge: "start" | "end", e: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    // Where on the handle it was grabbed, so dragging doesn't jump the edge to the pointer.
    const handleRect = e.currentTarget.getBoundingClientRect()
    fine.begin(e.clientX, e.clientX - (handleRect.left + handleRect.width / 2), () =>
      edge === "start" ? valueRef.current.startMs : valueRef.current.endMs,
    )
    setDragging(edge)
  }

  function onHandleMove(edge: "start" | "end", e: ReactPointerEvent<HTMLButtonElement>) {
    if (dragging === edge) moveEdge(edge, fine.move(e.clientX))
  }

  function onHandleUp() {
    const zoomed = fine.end()
    const t = tip.current
    window.clearTimeout(t.timer)
    if (zoomed) t.zoomed = true
    if (zoomable && !zoomed && !t.zoomed && t.shown < TIP_TIMES) {
      t.shown++
      setShowTip(true)
      t.timer = window.setTimeout(() => setShowTip(false), TIP_MS)
    } else setShowTip(false)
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
    if (dragging === "move" && !shift.current.moved) onSeek(fine.msAt(e.clientX))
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
  const ruler = rulerTicks(view, trackWidth)

  return (
    <div className={`ed-trim${disabled ? " is-disabled" : ""}`}>
      <div
        ref={trackRef}
        className={`ed-trim-track${fine.zoomed ? " is-zoomed" : ""}${fine.zooming ? " is-zooming" : ""}`}
        onPointerDown={(e) => {
          if (!disabled) onSeek(fine.msAt(e.clientX))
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
        <div ref={playheadRef} className="ed-trim-playhead" aria-hidden="true">
          <div ref={playheadLabelRef} className="ed-trim-playhead-label" />
        </div>
        {fine.zoomed && (
          <div className="ed-fine-note is-inside" aria-live="polite">
            Fine-tuning · release to zoom out
          </div>
        )}
        {showTip && (
          <div className="ed-trim-tip" role="status">
            Tip: hold a handle still to fine-tune
          </div>
        )}
        {handle("start")}
        {handle("end")}
      </div>
      <div className="ed-trim-ruler" aria-hidden="true">
        {ruler.ticks.map(({ ms, major }) => {
          const f = fraction(ms)
          const pin = rulerPin(f * trackWidth, trackWidth, RULER_EDGE_PX)
          return (
            <div key={ms} className={`ed-trim-rule${major ? " is-major" : ""}`} style={{ left: `${f * 100}%` }}>
              {major && <span className={`ed-trim-rule-label${pin ? ` is-at-${pin}` : ""}`}>{formatRulerTime(ms, ruler.stepMs)}</span>}
            </div>
          )
        })}
      </div>
      <div className="ed-trim-row">
        <span className="ed-trim-edge">
          <span className="ed-trim-label">Start</span>
          <span className="ed-trim-time">{formatTime(value.startMs)}</span>
        </span>
        <span className="ed-trim-length">
          Scene duration: <strong>{formatMinSec(trimLength(value))}</strong>
        </span>
        <span className="ed-trim-edge is-end">
          <span className="ed-trim-label">End</span>
          <span className="ed-trim-time">{formatTime(value.endMs)}</span>
        </span>
      </div>
    </div>
  )
}
