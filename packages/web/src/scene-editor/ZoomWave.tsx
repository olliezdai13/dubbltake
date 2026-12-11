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
import { edgePanMs, fineView, HOLD_SLOP_PX, HOLD_STILL_MS, LINE_FINE_WINDOW_MS, panView } from "./fine-zoom"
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
/** How long the view takes to zoom in; matches the transition in editor.css. */
const ZOOM_ANIMATION_MS = 150

interface EdgeDrag {
  pointerId: number
  edge: "start" | "end"
  clip: SceneClip
  pointerX: number
  /** Where the pointer last moved more than HOLD_SLOP_PX from. */
  stillX: number
  zoomed: boolean
  /** How far the edge sits from the pointer, once zooming has moved it to the middle. */
  offsetX: number
}

export function ZoomWave({ clip, voice, durationMs, color, now, onChange, onSeek, disabled }: ZoomWaveProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [held, setHeld] = useState<{ startMs: number; endMs: number } | null>(null)
  const drag = useRef<EdgeDrag | null>(null)
  const [fine, setFine] = useState(false)
  const [zooming, setZooming] = useState(false)
  const holdTimer = useRef<number | undefined>(undefined)
  const zoomTimer = useRef<number | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current)
      window.clearTimeout(zoomTimer.current)
    },
    [],
  )

  const view = held ?? zoomWindow(clip, durationMs)
  const span = Math.max(1, view.endMs - view.startMs)
  // Not clamped: zoomed in, an edge outside the view stays out of sight (the box clips it) rather than pinned to its side.
  const at = (ms: number) => ((ms - view.startMs) / span) * 100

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

  function msAtPointer(e: { clientX: number }, v: { startMs: number; endMs: number } = viewRef.current): number {
    const rect = boxRef.current!.getBoundingClientRect()
    const f = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1)
    return Math.round(v.startMs + f * Math.max(1, v.endMs - v.startMs))
  }

  /** Moves the dragged edge to the pointer, in the view `v`. */
  function dragEdgeTo(clientX: number, v: { startMs: number; endMs: number }) {
    const d = drag.current
    if (!d) return
    const moved = moveEdge(d.clip, d.edge, msAtPointer({ clientX: clientX - d.offsetX }, v), durationMs)
    d.clip = moved
    onChange(moved)
    onSeek(d.edge === "start" ? moved.startMs : moved.endMs)
  }
  const dragEdgeRef = useRef(dragEdgeTo)
  useEffect(() => {
    dragEdgeRef.current = dragEdgeTo
  })

  /** (Re)starts the wait for a dragged edge to stay still, after which the view zooms closer around it. */
  function armHold() {
    window.clearTimeout(holdTimer.current)
    const d = drag.current
    if (!d || d.zoomed) return
    const v = viewRef.current
    // Only worth it when the view is well wider than the close window.
    if (v.endMs - v.startMs < LINE_FINE_WINDOW_MS * 1.5) return
    holdTimer.current = window.setTimeout(() => {
      const current = drag.current
      if (!current) return
      current.zoomed = true
      const atMs = current.edge === "start" ? current.clip.startMs : current.clip.endMs
      const next = fineView(atMs, durationMs, LINE_FINE_WINDOW_MS)
      const held = { startMs: next.fromMs, endMs: next.toMs }
      // The edge moves to the middle; keep it that far from the pointer, so it doesn't jump back under it.
      const rect = boxRef.current!.getBoundingClientRect()
      current.offsetX = current.pointerX - (rect.left + ((atMs - held.startMs) / LINE_FINE_WINDOW_MS) * rect.width)
      viewRef.current = held
      setHeld(held)
      setFine(true)
      setZooming(true)
      window.clearTimeout(zoomTimer.current)
      zoomTimer.current = window.setTimeout(() => setZooming(false), ZOOM_ANIMATION_MS)
    }, HOLD_STILL_MS)
  }

  // While zoomed, the edge near or past either end of the view scrolls it.
  useEffect(() => {
    if (!fine) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(t) {
      const elapsed = t - last
      last = t
      const d = drag.current
      const box = boxRef.current
      if (d && box) {
        const rect = box.getBoundingClientRect()
        const by = edgePanMs(d.pointerX - d.offsetX - rect.left, rect.width, elapsed, LINE_FINE_WINDOW_MS)
        const v = viewRef.current
        if (by !== 0) {
          const next = panView({ fromMs: v.startMs, toMs: v.endMs }, by, durationMs)
          if (next.fromMs !== v.startMs) {
            const held = { startMs: next.fromMs, endMs: next.toMs }
            viewRef.current = held
            setHeld(held)
            dragEdgeRef.current(d.pointerX, held)
          }
        }
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [fine, durationMs])

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0) return
    const edge = (e.target as HTMLElement).dataset.edge as "start" | "end" | undefined
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (!edge) {
      onSeek(msAtPointer(e))
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointerId: e.pointerId, edge, clip, pointerX: e.clientX, stillX: e.clientX, zoomed: false, offsetX: 0 }
    setHeld(view)
    onSeek(edge === "start" ? clip.startMs : clip.endMs)
    armHold()
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    d.pointerX = e.clientX
    if (Math.abs(e.clientX - d.stillX) > HOLD_SLOP_PX) {
      d.stillX = e.clientX
      armHold()
    }
    dragEdgeTo(e.clientX, viewRef.current)
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    window.clearTimeout(holdTimer.current)
    setHeld(null)
    setFine(false)
  }

  const left = at(clip.startMs)
  const right = at(clip.endMs)
  return (
    <div
      ref={boxRef}
      className={`ed-zoom${disabled ? " is-disabled" : ""}${fine ? " is-fine" : ""}${zooming ? " is-zooming" : ""}`}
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
      {fine && <div className="ed-zoom-note">Fine-tuning · release to zoom out</div>}
    </div>
  )
}
