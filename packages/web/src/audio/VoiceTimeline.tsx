/**
 * A horizontal amplitude timeline: one waveform lane per audio source (the
 * clip's original voice, the player's dub), over a fixed time window, with a
 * playhead. Lanes are given as audio layers already cut to what should show,
 * so SFX and other characters' voices outside the clip never appear.
 *
 * The waveform is drawn once per change of lanes or window; the playhead is a
 * positioned element, so it can move every frame without redrawing.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react"
import type { AudioLayer } from "./scene-player"

export interface TimelineLane {
  label: string
  layers: AudioLayer[]
}

interface Props {
  window: { start: number; end: number }
  lanes: TimelineLane[]
  /** Scene time ranges to shade, e.g. the clip itself inside its recording window. */
  marks: { start: number; end: number }[]
  /** Scene time being heard, or null to hide the playhead. */
  playhead: number | null
  /** Drawn over the track, under the playhead, e.g. cues positioned in % of the window. */
  overlay?: ReactNode
}

/**
 * Each lane's height in px, unless the page sets `--voice-lane-h` on the
 * timeline (the dubbing desk makes it slimmer on phones). The canvas is drawn
 * at whatever size it ends up, and again when that size changes.
 */
const LANE_HEIGHT = 48
const LANE_HEIGHT_CSS = `var(--voice-lane-h, ${LANE_HEIGHT}px)`

export function VoiceTimeline({ window: view, lanes, marks, playhead, overlay }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const duration = view.end - view.start
  const size = useBoxSize(canvasRef)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || duration <= 0 || lanes.length === 0) return
    const ratio = globalThis.devicePixelRatio || 1
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
    const laneHeight = Math.max(1, Math.round((canvas.clientHeight / lanes.length) * ratio))
    canvas.width = width
    canvas.height = laneHeight * lanes.length
    const g = canvas.getContext("2d")!
    const color = getComputedStyle(canvas).color

    // Before the scene starts (a lead-in near time 0 counts down there): stripes.
    if (view.start < 0) {
      const x1 = Math.min(width, (-view.start / duration) * width)
      g.fillStyle = "#8882"
      const step = 8 * ratio
      g.save()
      g.beginPath()
      g.rect(0, 0, x1, canvas.height)
      g.clip()
      for (let x = -canvas.height; x < x1; x += step * 2) {
        g.beginPath()
        g.moveTo(x, canvas.height)
        g.lineTo(x + canvas.height, 0)
        g.lineTo(x + canvas.height + step, 0)
        g.lineTo(x + step, canvas.height)
        g.fill()
      }
      g.restore()
    }

    g.fillStyle = "#8884"
    for (const mark of marks) {
      const x0 = ((mark.start - view.start) / duration) * width
      const x1 = ((mark.end - view.start) / duration) * width
      g.fillRect(x0, 0, x1 - x0, canvas.height)
    }
    // Where each marked range starts (the line), as a bold edge to aim for.
    g.fillStyle = getComputedStyle(canvas).getPropertyValue("--voice-mark-edge").trim() || "#e5484d"
    for (const mark of marks) {
      const x0 = Math.round(((mark.start - view.start) / duration) * width)
      g.fillRect(x0 - ratio, 0, 2 * ratio, canvas.height)
    }

    g.fillStyle = color
    lanes.forEach((lane, i) => {
      const peaks = columnPeaks(lane.layers, view.start, duration, width)
      // Each lane is scaled to its own loudest point, so a quiet dub still shows its shape.
      const max = peaks.reduce((m, p) => Math.max(m, p), 0) || 1
      const mid = laneHeight * i + laneHeight / 2
      for (let x = 0; x < width; x++) {
        const h = Math.max(ratio, (peaks[x] / max) * (laneHeight / 2 - ratio))
        g.fillRect(x, mid - h, 1, h * 2)
      }
    })
  }, [view.start, duration, lanes, marks, size])

  const playheadPct = playhead === null ? null : ((playhead - view.start) / duration) * 100

  return (
    <div className="voice-timeline" style={{ "--voice-lanes": lanes.length } as CSSProperties}>
      <div className="voice-timeline-labels">
        {lanes.map((lane) => (
          <div key={lane.label} style={{ height: LANE_HEIGHT_CSS }}>
            {lane.label}
          </div>
        ))}
      </div>
      <div className="voice-timeline-track">
        <canvas ref={canvasRef} style={{ height: `calc(${LANE_HEIGHT_CSS} * var(--voice-lanes))` }} />
        {overlay}
        {playheadPct !== null && playheadPct >= 0 && playheadPct <= 100 && (
          <div className="voice-timeline-playhead" style={{ left: `${playheadPct}%` }} />
        )}
      </div>
    </div>
  )
}

/** The element's size in CSS px, kept up to date as it changes (a phone turned sideways, a panel opening). */
function useBoxSize(ref: RefObject<HTMLElement | null>): string {
  const [size, setSize] = useState("")
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setSize(`${el.clientWidth}x${el.clientHeight}`))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return size
}

/** Peak absolute sample per pixel column, across all layers and channels. */
function columnPeaks(layers: AudioLayer[], viewStart: number, duration: number, columns: number): Float32Array {
  const peaks = new Float32Array(columns)
  const secPerColumn = duration / columns
  for (const layer of layers) {
    const { buffer, sceneOffset } = layer
    const from = Math.max(viewStart, layer.from ?? sceneOffset)
    const to = Math.min(viewStart + duration, layer.to ?? Infinity, sceneOffset + buffer.duration)
    if (to <= from) continue
    const rate = buffer.sampleRate
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch)
      const firstCol = Math.floor((from - viewStart) / secPerColumn)
      const lastCol = Math.min(columns - 1, Math.ceil((to - viewStart) / secPerColumn))
      for (let x = firstCol; x <= lastCol; x++) {
        const t0 = Math.max(from, viewStart + x * secPerColumn)
        const t1 = Math.min(to, viewStart + (x + 1) * secPerColumn)
        const i1 = Math.min(data.length, Math.ceil((t1 - sceneOffset) * rate))
        let peak = peaks[x]
        for (let i = Math.max(0, Math.floor((t0 - sceneOffset) * rate)); i < i1; i++) {
          const s = Math.abs(data[i])
          if (s > peak) peak = s
        }
        peaks[x] = peak
      }
    }
  }
  return peaks
}
