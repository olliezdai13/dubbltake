import { useRef, useState } from "react"
import { TrimBar } from "../scene-editor/TrimBar"
import { initialTrim, shiftTrim, type TrimRange } from "../scene-editor/trim-model"
import "../scene-editor/editor.css"

/**
 * The trim bar on long and short videos, with fine-tuning on: drag, hold a
 * handle still, or drag the kept part. The 30-minute video starts at the
 * longest trim, so dragging a handle outward moves the whole part.
 */
const VIDEOS = [
  { name: "30-minute video, longest trim", durationMs: 1_800_000, atLongest: true },
  { name: "10-minute video", durationMs: 600_000 },
  { name: "45-second video", durationMs: 45_000 },
]

export function TrimBarGallery() {
  return (
    <div data-theme="dark" className="dt-sg-dark-bg" style={{ display: "grid", gap: 40, paddingTop: 32 }}>
      {VIDEOS.map((video) => (
        <DemoTrimBar key={video.name} {...video} />
      ))}
    </div>
  )
}

function DemoTrimBar({ name, durationMs, atLongest = false }: { name: string; durationMs: number; atLongest?: boolean }) {
  const [range, setRange] = useState<TrimRange>(() =>
    atLongest
      ? shiftTrim(initialTrim(durationMs), durationMs * 0.2, durationMs)
      : { startMs: Math.round(durationMs * 0.2), endMs: Math.round(durationMs * 0.6) },
  )
  const playhead = useRef(initialTrim(durationMs).startMs)
  return (
    <div>
      <p className="dt-sg-lede">{name}</p>
      <TrimBar durationMs={durationMs} value={range} onChange={setRange} onSeek={(ms) => (playhead.current = ms)} now={() => playhead.current} fineTune />
    </div>
  )
}
