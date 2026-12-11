/**
 * The scene editor's timeline: the whole scene from start to end, under the
 * video. The voices-only waveform sits on top (so you can see where people
 * talk), the intervals stack in rows beneath it, and a playhead follows the
 * video.
 *
 * The waveform strip is for moving through the scene: click or drag on it
 * to scrub. The rows of lines below are for lines only:
 * - Click a line to select it; click it again (or click empty space) to
 *   deselect.
 * - Drag on empty space (or over a locked line) to make a new line. The
 *   video scrubs along with the pointer.
 * - Drag a selected line's edges to fine-tune it, scrubbing as you go. On a
 *   long scene, hold an edge still and the timeline zooms to a short window
 *   centred on it (see fine-zoom.ts), scrolling when the edge nears either
 *   end; letting go shows the whole scene again.
 * Dragging that starts on an unlocked line does nothing, so a slip while
 * selecting never makes or moves anything.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import type { SceneClip, SceneRole } from "@dubbltake/shared"
import { ThumbnailMarker } from "./ThumbnailMarker"
import { drawWaveform } from "./waveform"
import { canFineTune, edgePanMs, fineView, HOLD_SLOP_PX, HOLD_STILL_MS, panView, viewFraction, viewMsAt, wholeView, type ZoomView } from "./fine-zoom"
import { CLICK_SLOP_PX, dragRange, formatTime, hitInterval, layoutRows, moveEdge, tickStepMs } from "./timeline-model"

interface SceneTimelineProps {
  durationMs: number
  clips: readonly SceneClip[]
  roles: readonly SceneRole[]
  colorFor: (roleId: string) => string
  selectedId: string | null
  locked: ReadonlySet<string>
  /** The voices-only stem, drawn as a waveform. */
  voice: AudioBuffer
  /** The scene time now, in ms, read every frame for the playhead. */
  now: () => number
  disabled: boolean
  /** Show this moment in the video (while dragging, or on a click). */
  onSeek: (ms: number) => void
  onCreate: (range: { startMs: number; endMs: number }) => void
  /** A click on an interval: select it, or deselect it if it's already selected. */
  onToggle: (id: string) => void
  /** A click on empty space among the lines. */
  onDeselect: () => void
  onChange: (clip: SceneClip) => void
  /** Where the thumbnail is taken from, shown by the marker above the timeline. */
  thumbnailMs: number
  /** The scene's video, for the thumbnail marker's preview. */
  videoUrl: string
  onPlaceThumbnail: (ms: number) => void
}

const WAVE_HEIGHT = 56
const ROW_HEIGHT = 34
const MIN_ROWS = 2
/** How long the timeline takes to zoom in or out; matches the transition in editor.css. */
const ZOOM_ANIMATION_MS = 150
/** A ruler label this near an end of the timeline is pinned to that end, so it stays on screen. */
const RULER_EDGE_PX = 20

type Drag =
  | { kind: "scrub"; pointerId: number }
  | { kind: "create"; pointerId: number; anchorMs: number; startX: number; moved: boolean; hit: string | null }
  | { kind: "edge"; pointerId: number; clip: SceneClip; edge: "start" | "end"; pointerX: number; stillX: number; zoomed: boolean; offsetX: number }

export function SceneTimeline(props: SceneTimelineProps) {
  const { durationMs, clips, roles, colorFor, selectedId, locked, voice, now, disabled } = props
  const trackRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const [draft, setDraft] = useState<{ startMs: number; endMs: number } | null>(null)
  const [width, setWidth] = useState(0)
  /** The zoomed window while fine-tuning an edge; null shows the whole scene. */
  const [zoom, setZoom] = useState<ZoomView | null>(null)
  const [zooming, setZooming] = useState(false)
  const view = zoom ?? wholeView(durationMs)
  const viewRef = useRef(view)
  const holdTimer = useRef<number | undefined>(undefined)
  const zoomTimer = useRef<number | undefined>(undefined)
  const zoomable = canFineTune(durationMs)
  const fraction = (ms: number) => viewFraction(ms, view)
  useEffect(() => {
    viewRef.current = view
  })
  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current)
      window.clearTimeout(zoomTimer.current)
    },
    [],
  )

  const { rows, count } = layoutRows(clips)
  const rowCount = Math.max(MIN_ROWS, count)
  const roleName = new Map(roles.map((r) => [r.id, r.name]))

  // Width, for the waveform and pointer maths.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const observer = new ResizeObserver(() => setWidth(track.clientWidth))
    observer.observe(track)
    setWidth(track.clientWidth)
    return () => observer.disconnect()
  }, [])

  // The waveform of what the timeline shows: the whole scene, or the zoomed window.
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas && width > 0) drawWaveform(canvas, voice, view.fromMs, view.toMs, width, WAVE_HEIGHT)
  }, [voice, width, view.fromMs, view.toMs])

  // The playhead follows the video every frame, without re-rendering.
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const el = playheadRef.current
      if (el) {
        const f = viewFraction(now(), viewRef.current)
        el.style.left = `${f * 100}%`
        el.style.visibility = f < 0 || f > 1 ? "hidden" : ""
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [now, durationMs])

  /** Scene time under the pointer, in the view `v` (what's shown now, by default). */
  function pointerMs(e: { clientX: number }, v: ZoomView = viewRef.current): number {
    const rect = trackRef.current!.getBoundingClientRect()
    return viewMsAt(e.clientX - rect.left, rect.width, v)
  }

  /** Zoom in or out, animating the change. */
  function showZoom(next: ZoomView | null) {
    viewRef.current = next ?? wholeView(durationMs)
    setZoom(next)
    setZooming(true)
    window.clearTimeout(zoomTimer.current)
    zoomTimer.current = window.setTimeout(() => setZooming(false), ZOOM_ANIMATION_MS)
  }

  /** (Re)starts the wait for a dragged edge to stay still, after which the timeline zooms around it. */
  function armHold() {
    window.clearTimeout(holdTimer.current)
    const drag = dragRef.current
    if (!zoomable || drag?.kind !== "edge" || drag.zoomed) return
    holdTimer.current = window.setTimeout(() => {
      const current = dragRef.current
      if (current?.kind !== "edge") return
      current.zoomed = true
      const atMs = current.edge === "start" ? current.clip.startMs : current.clip.endMs
      const next = fineView(atMs, durationMs)
      // The edge moves to the middle; keep it that far from the pointer, so it doesn't jump back under it.
      const rect = trackRef.current!.getBoundingClientRect()
      current.offsetX = current.pointerX - (rect.left + viewFraction(atMs, next) * rect.width)
      showZoom(next)
    }, HOLD_STILL_MS)
  }

  /** Moves the dragged edge to the pointer, in the view `v`. */
  function dragEdgeTo(clientX: number, v: ZoomView) {
    const drag = dragRef.current
    if (drag?.kind !== "edge") return
    const moved = moveEdge(drag.clip, drag.edge, pointerMs({ clientX: clientX - drag.offsetX }, v), durationMs)
    drag.clip = moved
    props.onChange(moved)
    props.onSeek(drag.edge === "start" ? moved.startMs : moved.endMs)
  }
  const dragEdgeRef = useRef(dragEdgeTo)
  useEffect(() => {
    dragEdgeRef.current = dragEdgeTo
  })

  // While zoomed, the edge near or past either end of the timeline scrolls the window.
  const zoomed = zoom !== null
  useEffect(() => {
    if (!zoomed) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(t) {
      const elapsed = t - last
      last = t
      const drag = dragRef.current
      const track = trackRef.current
      if (drag?.kind === "edge" && track) {
        const rect = track.getBoundingClientRect()
        const by = edgePanMs(drag.pointerX - drag.offsetX - rect.left, rect.width, elapsed)
        const v = viewRef.current
        if (by !== 0) {
          const next = panView(v, by, durationMs)
          if (next.fromMs !== v.fromMs) {
            viewRef.current = next
            setZoom(next)
            dragEdgeRef.current(drag.pointerX, next)
          }
        }
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [zoomed, durationMs])

  /** The interval row under the pointer, or null over the waveform and ruler. */
  function pointerRow(e: { clientY: number }): number | null {
    const rect = trackRef.current!.getBoundingClientRect()
    const y = e.clientY - rect.top - WAVE_HEIGHT
    return y < 0 ? null : Math.min(rowCount - 1, Math.floor(y / ROW_HEIGHT))
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0) return
    const ms = pointerMs(e)
    const edge = (e.target as HTMLElement).dataset.edge as "start" | "end" | undefined
    const selected = clips.find((c) => c.id === selectedId)
    e.currentTarget.setPointerCapture(e.pointerId)
    // A field being typed in lets go, so Space and Escape work on the timeline again.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (edge && selected) {
      dragRef.current = { kind: "edge", pointerId: e.pointerId, clip: selected, edge, pointerX: e.clientX, stillX: e.clientX, zoomed: false, offsetX: 0 }
      props.onSeek(edge === "start" ? selected.startMs : selected.endMs)
      armHold()
      return
    }
    const row = pointerRow(e)
    if (row === null) {
      dragRef.current = { kind: "scrub", pointerId: e.pointerId }
      props.onSeek(ms)
      return
    }
    const hit = hitInterval(ms, clips, rows, row, locked)
    dragRef.current = { kind: "create", pointerId: e.pointerId, anchorMs: ms, startX: e.clientX, moved: false, hit: hit?.id ?? null }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const ms = pointerMs(e)
    if (drag.kind === "scrub") {
      props.onSeek(ms)
      return
    }
    if (drag.kind === "edge") {
      drag.pointerX = e.clientX
      if (Math.abs(e.clientX - drag.stillX) > HOLD_SLOP_PX) {
        drag.stillX = e.clientX
        armHold()
      }
      dragEdgeTo(e.clientX, viewRef.current)
      return
    }
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < CLICK_SLOP_PX) return
    drag.moved = true
    // Only a press on empty space (or a locked line) draws a new one.
    if (drag.hit) return
    setDraft(dragRange(drag.anchorMs, ms, durationMs))
    props.onSeek(ms)
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    endDrag()
    if (drag.kind !== "create") return
    if (drag.moved) {
      if (!drag.hit) props.onCreate(dragRange(drag.anchorMs, pointerMs(e), durationMs))
    } else if (drag.hit) props.onToggle(drag.hit)
    else props.onDeselect()
  }

  function endDrag() {
    dragRef.current = null
    setDraft(null)
    window.clearTimeout(holdTimer.current)
    if (zoom) showZoom(null)
  }

  const span = view.toMs - view.fromMs
  const step = tickStepMs(span, Math.max(4, Math.floor(width / 90)))
  const ticks: number[] = []
  for (let t = Math.ceil(view.fromMs / step) * step; t <= view.toMs; t += step) ticks.push(t)
  const tickPin = (t: number) => {
    const x = fraction(t) * width
    return x < RULER_EDGE_PX ? " is-at-start" : x > width - RULER_EDGE_PX ? " is-at-end" : ""
  }

  return (
    <div className="ed-timeline">
      {/* The marker is placed on the whole scene, so it steps aside while the timeline is zoomed. */}
      <div style={{ visibility: zoom ? "hidden" : undefined }}>
        <ThumbnailMarker durationMs={durationMs} atMs={props.thumbnailMs} videoUrl={props.videoUrl} disabled={disabled} onPlace={props.onPlaceThumbnail} />
      </div>
      <div className="ed-ruler" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className={`ed-tick${tickPin(t)}`} style={{ left: `${fraction(t) * 100}%` }}>
            {formatTime(t).replace(/\.\d+$/, "")}
          </span>
        ))}
      </div>
      <div
        ref={trackRef}
        className={`ed-track${disabled ? " is-disabled" : ""}${zoom ? " is-zoomed" : ""}${zooming ? " is-zooming" : ""}`}
        style={{ height: WAVE_HEIGHT + rowCount * ROW_HEIGHT }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
        role="application"
        aria-label="Scene timeline. Drag the waveform to scrub; drag below it to mark a line; click a line to select it."
      >
        <canvas ref={canvasRef} className="ed-wave" style={{ height: WAVE_HEIGHT }} />
        {/* A lighter floor under the line rows, so the scrub strip and the lines read as two areas. */}
        <div className="ed-rows-bg" style={{ top: WAVE_HEIGHT }} aria-hidden="true" />
        {ticks.map((t) => (
          <span key={t} className="ed-gridline" style={{ left: `${fraction(t) * 100}%` }} />
        ))}
        {clips.map((clip) => {
          const isSelected = clip.id === selectedId
          const isLocked = locked.has(clip.id)
          const left = fraction(clip.startMs) * 100
          const right = fraction(clip.endMs) * 100
          if (right < 0 || left > 100) return null
          return (
            <div
              key={clip.id}
              className={["ed-interval", isSelected && "is-selected", isLocked && "is-locked"].filter(Boolean).join(" ")}
              style={{
                left: `${left}%`,
                width: `${Math.max(right - left, 0)}%`,
                top: WAVE_HEIGHT + (rows.get(clip.id) ?? 0) * ROW_HEIGHT + 3,
                height: ROW_HEIGHT - 6,
                background: colorFor(clip.roleId),
              }}
              title={`${roleName.get(clip.roleId) ?? "No role"}${clip.line ? `: ${clip.line}` : ""}`}
            >
              <span className="ed-interval-label">{clip.line || roleName.get(clip.roleId) || ""}</span>
              {isSelected && !isLocked && (
                <>
                  <span className="ed-handle ed-handle--start" data-edge="start" aria-hidden="true" title={zoomable ? "Drag to move · hold still to fine-tune" : undefined} />
                  <span className="ed-handle ed-handle--end" data-edge="end" aria-hidden="true" title={zoomable ? "Drag to move · hold still to fine-tune" : undefined} />
                </>
              )}
            </div>
          )
        })}
        {draft && (
          <div
            className="ed-interval ed-interval--draft"
            style={{
              left: `${fraction(draft.startMs) * 100}%`,
              width: `${(fraction(draft.endMs) - fraction(draft.startMs)) * 100}%`,
              top: WAVE_HEIGHT + 3,
              height: rowCount * ROW_HEIGHT - 6,
            }}
          />
        )}
        <div ref={playheadRef} className="ed-playhead" aria-hidden="true" />
        {zoom && <div className="ed-zoom-note">Fine-tuning · release to zoom out</div>}
      </div>
    </div>
  )
}
