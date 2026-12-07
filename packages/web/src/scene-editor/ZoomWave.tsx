/**
 * The selected line up close, in the line editor: the voices' waveform
 * around it with the line's edges as handles. It edits the same line as the
 * main timeline, so dragging an edge here moves it there too, and the other
 * way round. Only this line is shown.
 *
 * While an edge is being dragged the view holds still (otherwise it would
 * slide under the pointer); it refits the line when you let go.
 */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react"
import type { SceneClip } from "@dubbltake/shared"
import { fractionAt, moveEdge, zoomWindow } from "./timeline-model"
import { drawWaveform } from "./waveform"

interface ZoomWaveProps {
  clip: SceneClip
  voice: AudioBuffer
  durationMs: number
  color: string
  now: () => number
  onChange: (clip: SceneClip) => void
  onSeek: (ms: number) => void
  /** While a line plays: its edges can't be dragged. */
  disabled: boolean
}

const HEIGHT = 76

export function ZoomWave({ clip, voice, durationMs, color, now, onChange, onSeek, disabled }: ZoomWaveProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [held, setHeld] = useState<{ startMs: number; endMs: number } | null>(null)
  const drag = useRef<{ pointerId: number; edge: "start" | "end"; clip: SceneClip } | null>(null)

  const view = held ?? zoomWindow(clip, durationMs)
  const span = Math.max(1, view.endMs - view.startMs)
  const at = (ms: number) => fractionAt(ms - view.startMs, span) * 100

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(() => setWidth(box.clientWidth))
    observer.observe(box)
    setWidth(box.clientWidth)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas && width > 0) drawWaveform(canvas, voice, view.startMs, view.endMs, width, HEIGHT)
  }, [voice, view.startMs, view.endMs, width])

  // The playhead, when it's inside the view.
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = { startMs: view.startMs, endMs: view.endMs }
  }, [view.startMs, view.endMs])
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const el = playheadRef.current
      if (el) {
        const { startMs, endMs } = viewRef.current
        const t = now()
        el.style.display = t >= startMs && t <= endMs ? "block" : "none"
        el.style.left = `${fractionAt(t - startMs, Math.max(1, endMs - startMs)) * 100}%`
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [now])

  function msAtPointer(e: { clientX: number }): number {
    const rect = boxRef.current!.getBoundingClientRect()
    const f = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1)
    return Math.round(view.startMs + f * span)
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0) return
    const edge = (e.target as HTMLElement).dataset.edge as "start" | "end" | undefined
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (!edge) {
      onSeek(msAtPointer(e))
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointerId: e.pointerId, edge, clip }
    setHeld(view)
    onSeek(edge === "start" ? clip.startMs : clip.endMs)
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    const moved = moveEdge(d.clip, d.edge, msAtPointer(e), durationMs)
    onChange(moved)
    onSeek(d.edge === "start" ? moved.startMs : moved.endMs)
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    setHeld(null)
  }

  const left = at(clip.startMs)
  const right = at(clip.endMs)
  return (
    <div
      ref={boxRef}
      className={`ed-zoom${disabled ? " is-disabled" : ""}`}
      style={{ height: HEIGHT, "--role": color } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      aria-label="This line up close. Drag its edges to fine-tune it."
    >
      <canvas ref={canvasRef} className="ed-zoom-wave" style={{ height: HEIGHT }} />
      <div className="ed-zoom-line" style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}>
        <span className="ed-zoom-handle ed-zoom-handle--start" data-edge="start" />
        <span className="ed-zoom-handle ed-zoom-handle--end" data-edge="end" />
      </div>
      <div ref={playheadRef} className="ed-playhead" aria-hidden="true" />
    </div>
  )
}
