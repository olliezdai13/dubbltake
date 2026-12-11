import { useMemo, useRef, useState } from "react"
import type { SceneClip, SceneRole } from "@dubbltake/shared"
import { SceneTimeline } from "../scene-editor/SceneTimeline"
import { ZoomWave } from "../scene-editor/ZoomWave"
import "../scene-editor/editor.css"

/**
 * A made-up five-minute scene: two roles taking turns, with the selected
 * line's close-up under the timeline as in the line editor, so dragging a
 * line's edges (and holding one still to zoom) can be tried on both.
 */
const DURATION_MS = 300_000
const ROLES: SceneRole[] = [
  { id: "a", name: "Captain" },
  { id: "b", name: "Navigator" },
]
const COLORS: Record<string, string> = { a: "#ffd166", b: "#06d6a0" }
const START_CLIPS: SceneClip[] = Array.from({ length: 24 }, (_, i) => ({
  id: `l${i}`,
  roleId: i % 2 ? "b" : "a",
  startMs: 4_000 + i * 12_000,
  endMs: 4_000 + i * 12_000 + 5_500,
  line: `Line ${i + 1}`,
}))

/** Speech-like bursts where the lines are, quiet elsewhere. */
function fakeVoice(clips: readonly SceneClip[]): AudioBuffer {
  const rate = 4000
  const buffer = new AudioBuffer({ length: (DURATION_MS / 1000) * rate, sampleRate: rate })
  const data = buffer.getChannelData(0)
  for (const clip of clips) {
    for (let i = Math.floor((clip.startMs / 1000) * rate); i < (clip.endMs / 1000) * rate; i++) {
      const t = i / rate
      data[i] = (0.3 + 0.6 * Math.abs(Math.sin(t * 3.1))) * Math.sin(i * 0.7)
    }
  }
  return buffer
}

export function SceneTimelineGallery() {
  const [clips, setClips] = useState(START_CLIPS)
  const [selectedId, setSelectedId] = useState<string | null>("l5")
  const voice = useMemo(() => fakeVoice(START_CLIPS), [])
  const playhead = useRef(0)
  const selected = clips.find((c) => c.id === selectedId) ?? null
  const onChange = (clip: SceneClip) => setClips((all) => all.map((c) => (c.id === clip.id ? clip : c)))
  return (
    <div data-theme="dark" className="dt-sg-dark-bg" style={{ paddingTop: 16, display: "grid", gap: 16 }}>
      <SceneTimeline
        durationMs={DURATION_MS}
        clips={clips}
        roles={ROLES}
        colorFor={(id) => COLORS[id] ?? "#a8aec2"}
        selectedId={selectedId}
        locked={new Set()}
        voice={voice}
        now={() => playhead.current}
        disabled={false}
        onSeek={(ms) => (playhead.current = ms)}
        onCreate={() => {}}
        onToggle={(id) => setSelectedId((s) => (s === id ? null : id))}
        onDeselect={() => setSelectedId(null)}
        onChange={onChange}
        thumbnailMs={30_000}
        videoUrl=""
        onPlaceThumbnail={() => {}}
      />
      {selected && (
        <ZoomWave
          clip={selected}
          voice={voice}
          durationMs={DURATION_MS}
          color={COLORS[selected.roleId]}
          now={() => playhead.current}
          onChange={onChange}
          onSeek={(ms) => (playhead.current = ms)}
          disabled={false}
        />
      )}
    </div>
  )
}
