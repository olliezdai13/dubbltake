/**
 * The selected line up close, in the line editor: the voices' waveform
 * around it with the line's edges as handles. It edits the same line as the
 * main timeline, so dragging an edge here moves it there too, and the other
 * way round. Only this line is shown.
 *
 * While an edge is being dragged the view holds still (otherwise it would
 * slide under the pointer); it refits the line when you let go. Hold an
 * edge still and the view zooms closer still, to LINE_FINE_WINDOW_MS
 * centred on the edge (see fine-zoom.ts), scrolling when the edge nears
 * either end.
 */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react"
import type { SceneClip } from "@dubbltake/shared"
import { LINE_FINE_WINDOW_MS, viewFraction, type ZoomView } from "./fine-zoom"
import { useElementWidth, usePlayhead } from "./timeline-hooks"
import { moveEdge, zoomWindow } from "./timeline-model"
import { useFineZoom } from "./use-fine-zoom"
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

/** The close-up's view of a line: the line with some room either side. */
function lineView(clip: SceneClip, durationMs: number): ZoomView {
  const { startMs, endMs } = zoomWindow(clip, durationMs)
  return { fromMs: startMs, toMs: endMs }
}

export function ZoomWave({ clip, voice, durationMs, color, now, onChange, onSeek, disabled }: ZoomWaveProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const width = useElementWidth(boxRef)
  /** The view held still while an edge is dragged. */
  const [held, setHeld] = useState<ZoomView | null>(null)
  const drag = useRef<{ pointerId: number; edge: "start" | "end"; clip: SceneClip } | null>(null)

  const baseView = held ?? lineView(clip, durationMs)
  const fine = useFineZoom({
    trackRef: boxRef,
    baseView,
    durationMs,
    windowMs: LINE_FINE_WINDOW_MS,
    // Only worth it when the view is well wider than the close window.
    canZoom: baseView.toMs - baseView.fromMs >= LINE_FINE_WINDOW_MS * 1.5,
    onPan: dragEdgeTo,
  })
  const { view } = fine
  // Not clamped: zoomed in, an edge outside the view stays out of sight (the box clips it) rather than pinned to its side.
  const at = (ms: number) => viewFraction(ms, view) * 100
  usePlayhead(playheadRef, now, fine.viewRef)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas && width > 0) drawWaveform(canvas, voice, view.fromMs, view.toMs, width, HEIGHT)
  }, [voice, view.fromMs, view.toMs, width])

  /** Moves the dragged edge to `ms`. */
  function dragEdgeTo(ms: number) {
    const d = drag.current
    if (!d) return
    const moved = moveEdge(d.clip, d.edge, ms, durationMs)
    d.clip = moved
    onChange(moved)
    onSeek(d.edge === "start" ? moved.startMs : moved.endMs)
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0) return
    const edge = (e.target as HTMLElement).dataset.edge as "start" | "end" | undefined
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (!edge) {
      onSeek(fine.msAt(e.clientX))
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const d = { pointerId: e.pointerId, edge, clip }
    drag.current = d
    setHeld(view)
    onSeek(edge === "start" ? clip.startMs : clip.endMs)
    fine.begin(e.clientX, 0, () => (d.edge === "start" ? d.clip.startMs : d.clip.endMs))
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === e.pointerId) dragEdgeTo(fine.move(e.clientX))
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    fine.end()
    setHeld(null)
  }

  const left = at(clip.startMs)
  const right = at(clip.endMs)
  return (
    <div
      ref={boxRef}
      className={`ed-zoom${disabled ? " is-disabled" : ""}${fine.zoomed ? " is-zoomed" : ""}${fine.zooming ? " is-zooming" : ""}`}
      style={{ height: HEIGHT, "--role": color } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      aria-label="This line up close. Drag its edges to fine-tune it."
    >
      <canvas ref={canvasRef} className="ed-zoom-wave" style={{ height: HEIGHT }} />
      <div className="ed-zoom-line" style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}>
        <span className="ed-zoom-handle ed-zoom-handle--start" data-edge="start" title="Drag to move · hold still to fine-tune" />
        <span className="ed-zoom-handle ed-zoom-handle--end" data-edge="end" title="Drag to move · hold still to fine-tune" />
      </div>
      <div ref={playheadRef} className="ed-playhead" aria-hidden="true" />
      {fine.zoomed && <div className="ed-fine-note is-inside">Fine-tuning · release to zoom out</div>}
    </div>
  )
}
