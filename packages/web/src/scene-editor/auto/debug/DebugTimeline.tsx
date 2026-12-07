/**
 * The debug view's timeline: every step of the automatic scene maker
 * stacked on one time axis (waveforms, speech, windows, words,
 * lines), zoomable and scrollable, with a playhead. Clicking empty space
 * plays from there; clicking a bar selects it and plays it.
 */

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react"
import { drawWaveform } from "../../waveform"
import type { DebugPlayer } from "./debug-player"

export interface Bar {
  key: string
  start: number
  end: number
  label?: string
  /** Shown on hover. */
  title?: string
  color?: string
  /** Extra class, e.g. "is-dropped". */
  className?: string
  /** Which sub-row of the track it sits in (0 first). */
  row?: number
  selected?: boolean
  onClick?: () => void
}

export type Track =
  | { kind: "wave"; key: string; label: string; buffer: AudioBuffer; color: string }
  | { kind: "bars"; key: string; label: string; bars: Bar[]; rows?: number; note?: string }

const WAVE_HEIGHT = 56
const ROW_HEIGHT = 24
/** Browsers cap canvas width; past this the timeline zooms out to fit. */
const MAX_WIDTH = 30_000
const TICK_STEPS = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]

interface DebugTimelineProps {
  durationSec: number
  /** Pixels per second asked for; capped so the whole scene fits MAX_WIDTH. */
  pxPerSec: number
  tracks: Track[]
  player: DebugPlayer
  /** Plays the chosen listening track from a time. */
  onSeek: (sec: number) => void
}

export function DebugTimeline({ durationSec, pxPerSec, tracks, player, onSeek }: DebugTimelineProps) {
  const pps = Math.min(pxPerSec, MAX_WIDTH / Math.max(durationSec, 0.1))
  const width = Math.max(1, Math.round(durationSec * pps))
  const x = (sec: number) => sec * pps
  const tick = TICK_STEPS.find((t) => t * pps >= 70) ?? 60
  const ticks: number[] = []
  for (let t = 0; t <= durationSec; t += tick) ticks.push(t)

  const heightOf = (track: Track) => (track.kind === "wave" ? WAVE_HEIGHT : (track.rows ?? 1) * ROW_HEIGHT + 4)

  return (
    <div className="adb-timeline">
      <div className="adb-labels">
        <div className="adb-label adb-ruler-label">Time (s)</div>
        {tracks.map((t) => (
          <div key={t.key} className="adb-label" style={{ height: heightOf(t) }} title={t.kind === "bars" ? t.note : undefined}>
            {t.label}
          </div>
        ))}
      </div>
      <div className="adb-scroll">
        <div
          className="adb-content"
          style={{ width }}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest(".adb-bar")) return
            const rect = e.currentTarget.getBoundingClientRect()
            onSeek(Math.max(0, Math.min(durationSec, (e.clientX - rect.left) / pps)))
          }}
        >
          <div className="adb-ruler">
            {ticks.map((t) => (
              <span key={t} className="adb-tick" style={{ left: x(t) }}>
                {formatTick(t, tick)}
              </span>
            ))}
          </div>
          {tracks.map((t) => (
            <div key={t.key} className={`adb-track adb-track--${t.kind}`} style={{ height: heightOf(t) }}>
              {t.kind === "wave" ? (
                <Wave buffer={t.buffer} durationSec={durationSec} width={width} color={t.color} />
              ) : (
                t.bars.map((b) => <BarView key={b.key} bar={b} left={x(b.start)} width={Math.max(2, x(b.end) - x(b.start))} />)
              )}
            </div>
          ))}
          <Playhead player={player} pps={pps} />
        </div>
      </div>
    </div>
  )
}

function BarView({ bar, left, width }: { bar: Bar; left: number; width: number }): ReactNode {
  return (
    <button
      type="button"
      className={`adb-bar${bar.className ? ` ${bar.className}` : ""}${bar.selected ? " is-selected" : ""}`}
      style={{ left, width, top: 2 + (bar.row ?? 0) * ROW_HEIGHT, background: bar.color }}
      title={bar.title}
      onClick={bar.onClick}
    >
      {bar.label}
    </button>
  )
}

function Wave({ buffer, durationSec, width, color }: { buffer: AudioBuffer; durationSec: number; width: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (ref.current) drawWaveform(ref.current, buffer, 0, durationSec * 1000, width, WAVE_HEIGHT)
  }, [buffer, durationSec, width])
  return <canvas ref={ref} className="adb-wave" style={{ width, height: WAVE_HEIGHT, color }} />
}

/** The playhead, moved every frame without re-rendering the timeline. */
function Playhead({ player, pps }: { player: DebugPlayer; pps: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const t = player.time()
      if (ref.current) {
        ref.current.style.display = t === null ? "none" : "block"
        if (t !== null) ref.current.style.transform = `translateX(${t * pps}px)`
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [player, pps])
  return <div ref={ref} className="adb-playhead" />
}

function formatTick(t: number, step: number): string {
  if (step < 1) return t.toFixed(2).replace(/0$/, "")
  if (t >= 60) return `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`
  return String(Math.round(t))
}
