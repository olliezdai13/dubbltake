/**
 * Picks the part of a video to keep: a bar the length of the video with a
 * handle at each end of the kept part. Used before processing (the launcher)
 * and on an open scene (the editor).
 *
 * - Drag a handle to move that edge; the video shows the frame there.
 * - Click the bar to look at that moment.
 * - The handles are sliders for the keyboard: arrows move 0.1 s, with Shift 1 s.
 * - Start here / End here set an edge to the video's playhead.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { Button } from "../ui"
import { formatTime, fractionAt, msAt } from "./timeline-model"
import { clampTrim, trimLength, type TrimRange } from "./trim-model"

interface TrimBarProps {
  durationMs: number
  value: TrimRange
  onChange: (range: TrimRange) => void
  /** Show this moment in the video. */
  onSeek: (ms: number) => void
  /** The video's playhead in ms, read every frame. */
  now: () => number
  disabled?: boolean
}

const SMALL_STEP_MS = 100
const BIG_STEP_MS = 1000

export function TrimBar({ durationMs, value, onChange, onSeek, now, disabled = false }: TrimBarProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<"start" | "end" | null>(null)

  // The playhead follows the video every frame without re-rendering.
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      if (playheadRef.current) playheadRef.current.style.left = `${fractionAt(now(), durationMs) * 100}%`
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [now, durationMs])

  function msFromPointer(e: ReactPointerEvent): number {
    const rect = trackRef.current!.getBoundingClientRect()
    return msAt(e.clientX - rect.left, rect.width, durationMs)
  }

  function moveEdge(edge: "start" | "end", ms: number) {
    const next = clampTrim(edge === "start" ? { ...value, startMs: ms } : { ...value, endMs: ms }, durationMs, edge)
    onChange(next)
    onSeek(edge === "start" ? next.startMs : next.endMs)
  }

  function onHandleDown(edge: "start" | "end", e: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    setDragging(edge)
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
    return (
      <button
        type="button"
        className={`ed-trim-handle is-${edge}${dragging === edge ? " is-dragging" : ""}`}
        style={{ left: `${fractionAt(at, durationMs) * 100}%` }}
        role="slider"
        aria-label={edge === "start" ? "Start of the part kept" : "End of the part kept"}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs)}
        aria-valuenow={at}
        aria-valuetext={formatTime(at)}
        disabled={disabled}
        onPointerDown={(e) => onHandleDown(edge, e)}
        onPointerMove={(e) => dragging === edge && moveEdge(edge, msFromPointer(e))}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
        onKeyDown={(e) => onHandleKey(edge, e)}
      />
    )
  }

  const left = fractionAt(value.startMs, durationMs) * 100
  const right = fractionAt(value.endMs, durationMs) * 100

  return (
    <div className={`ed-trim${disabled ? " is-disabled" : ""}`}>
      <div
        ref={trackRef}
        className="ed-trim-track"
        onPointerDown={(e) => {
          if (!disabled) onSeek(msFromPointer(e))
        }}
      >
        <div className="ed-trim-cut" style={{ left: 0, width: `${left}%` }} />
        <div className="ed-trim-kept" style={{ left: `${left}%`, width: `${right - left}%` }} />
        <div className="ed-trim-cut" style={{ left: `${right}%`, right: 0 }} />
        <div ref={playheadRef} className="ed-trim-playhead" aria-hidden="true" />
        {handle("start")}
        {handle("end")}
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
