import { useRef, useState } from "react"
import { TrimBar } from "../scene-editor/TrimBar"
import { initialTrim, type TrimRange } from "../scene-editor/trim-model"
import "../scene-editor/editor.css"

/** The trim bar on a long and a short video, with fine-tuning on: drag, hold a handle still, or drag the kept part. */
const VIDEOS = [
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

function DemoTrimBar({ name, durationMs }: { name: string; durationMs: number }) {
  const [range, setRange] = useState<TrimRange>(() => ({ startMs: Math.round(durationMs * 0.2), endMs: Math.round(durationMs * 0.6) }))
  const playhead = useRef(initialTrim(durationMs).startMs)
  return (
    <div>
      <p className="dt-sg-lede">{name}</p>
      <TrimBar durationMs={durationMs} value={range} onChange={setRange} onSeek={(ms) => (playhead.current = ms)} now={() => playhead.current} fineTune />
    </div>
  )
}
