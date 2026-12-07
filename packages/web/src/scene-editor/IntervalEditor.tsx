/**
 * The selected interval, right under the timeline: its times (typed, nudged
 * with the arrow keys, or taken from the playhead), its role and its line,
 * and buttons to hear it with and without its voice. With nothing selected it keeps
 * the same space and says how to start, so nothing below it ever moves.
 */

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react"
import { oneLine, TEXT_LIMITS, typingText, type SceneClip, type SceneRole } from "@dubbltake/shared"
import { Button, Icon, IconButton } from "../ui"
import { clampTime } from "./clip-bounds"
import type { ClipProblem } from "./export-problems"
import { formatTime, MIN_INTERVAL_MS, parseTime } from "./timeline-model"
import { ZoomWave } from "./ZoomWave"

export type PlayKind = "original" | "noVoice"

interface IntervalEditorProps {
  clip: SceneClip | null
  /** 1-based, in scene order. */
  number: number
  roles: readonly SceneRole[]
  colorFor: (roleId: string) => string
  durationMs: number
  /** The voices-only stem, for the zoomed waveform. */
  voice: AudioBuffer
  /** The scene time now, in ms, for the zoomed view's playhead. */
  now: () => number
  onSeek: (ms: number) => void
  problems: readonly ClipProblem[]
  /** A line is playing: its times and Delete are locked until it stops (its role and words can still change). */
  busy: boolean
  onChange: (clip: SceneClip) => void
  onDelete: (id: string) => void
  onDeselect: () => void
  onSetFromPlayhead: (edge: "startMs" | "endMs") => void
  onPlay: (kind: PlayKind) => void
}

export function IntervalEditor(props: IntervalEditorProps) {
  const { clip, roles, colorFor, durationMs, problems, busy } = props
  const lineRef = useRef<HTMLInputElement>(null)

  if (!clip) {
    return (
      <section className="ed-interval-editor is-empty" aria-label="Line">
        <Icon name="wave" size={28} />
        <p>
          <strong>Drag across the timeline</strong> where someone speaks to mark a line. The video follows as you
          drag. Click a line to edit it here.
        </p>
      </section>
    )
  }

  const timeProblem = problems.some((p) => p.field === "time")
  const update = (patch: Partial<SceneClip>) => props.onChange({ ...clip, ...patch })

  return (
    <section className="ed-interval-editor" aria-label={`Line ${props.number}`}>
      <div className="ed-ie-row">
        <span className="ed-ie-number" style={{ background: colorFor(clip.roleId) }}>
          {props.number}
        </span>
        <TimeField
          label="Start"
          value={clip.startMs}
          invalid={timeProblem}
          onCommit={(ms) => update({ startMs: Math.min(clampTime(ms, durationMs), clip.endMs - MIN_INTERVAL_MS) })}
          onFromPlayhead={() => props.onSetFromPlayhead("startMs")}
          disabled={busy}
        />
        <TimeField
          label="End"
          value={clip.endMs}
          invalid={timeProblem}
          onCommit={(ms) => update({ endMs: Math.max(clampTime(ms, durationMs), clip.startMs + MIN_INTERVAL_MS) })}
          onFromPlayhead={() => props.onSetFromPlayhead("endMs")}
          disabled={busy}
        />
        <span className="ed-ie-length">{((clip.endMs - clip.startMs) / 1000).toFixed(2)} s</span>
        <span className="ed-ie-actions">
          <IconButton icon="original" label="Play this line" size="sm" disabled={busy} onClick={() => props.onPlay("original")} />
          <IconButton icon="mute" label="Play it without the voice" size="sm" disabled={busy} onClick={() => props.onPlay("noVoice")} />
          <IconButton icon="trash" label="Delete this line" size="sm" disabled={busy} onClick={() => props.onDelete(clip.id)} />
          <IconButton icon="close" label="Done (deselect)" size="sm" onClick={props.onDeselect} />
        </span>
      </div>

      <ZoomWave
        clip={clip}
        voice={props.voice}
        durationMs={durationMs}
        color={colorFor(clip.roleId)}
        now={props.now}
        onChange={props.onChange}
        onSeek={props.onSeek}
        disabled={busy}
      />

      <div className="ed-ie-row">
        <div className="ed-ie-roles" role="radiogroup" aria-label="Role">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              role="radio"
              aria-checked={role.id === clip.roleId}
              className={`ed-role-pick${role.id === clip.roleId ? " is-picked" : ""}`}
              style={{ "--role": colorFor(role.id) } as CSSProperties}
              onClick={() => {
                update({ roleId: role.id })
                lineRef.current?.focus()
              }}
            >
              {role.id === clip.roleId && <Icon name="check" size={16} />}
              {role.name || "Unnamed"}
            </button>
          ))}
          {roles.length === 0 && <span className="ed-muted">Add a role above first.</span>}
        </div>
      </div>

      <label className="ed-ie-line">
        <span className="ed-label">Line</span>
        <input
          ref={lineRef}
          className="dt-input"
          type="text"
          value={clip.line}
          placeholder="What do they say?"
          maxLength={TEXT_LIMITS.line}
          onChange={(e) => update({ line: typingText(e.target.value, TEXT_LIMITS.line) })}
          onBlur={() => clip.line !== oneLine(clip.line, TEXT_LIMITS.line) && update({ line: oneLine(clip.line, TEXT_LIMITS.line) })}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur()
          }}
        />
      </label>
      {problems.length > 0 && (
        <p className="ed-ie-problem" role="status">
          {problems.map((p) => `This line ${p.text}.`).join(" ")}
        </p>
      )}
    </section>
  )
}

/**
 * A time, shown as "0:07.25". Type a new one and press Enter, or use the
 * arrow keys to nudge it by 10 ms (100 ms with Shift).
 */
function TimeField({
  label,
  value,
  invalid,
  onCommit,
  onFromPlayhead,
  disabled,
}: {
  label: string
  value: number
  invalid: boolean
  onCommit: (ms: number) => void
  onFromPlayhead: () => void
  disabled: boolean
}) {
  // While typing, the field shows what's typed; otherwise always the current time.
  const [text, setText] = useState<string | null>(null)

  function commit() {
    const ms = text === null ? null : parseTime(text)
    if (ms !== null) onCommit(ms)
    setText(null)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") e.currentTarget.blur()
    if (e.key === "Escape") {
      setText(null)
      e.currentTarget.blur()
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault()
      const step = (e.shiftKey ? 100 : 10) * (e.key === "ArrowUp" ? 1 : -1)
      setText(null)
      onCommit(value + step)
    }
  }

  return (
    <span className="ed-time">
      <label className="ed-time-label">
        <span className="ed-label">{label}</span>
        <input
          className="dt-input ed-time-input"
          type="text"
          inputMode="decimal"
          value={text ?? formatTime(value)}
          aria-invalid={invalid}
          disabled={disabled}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
        />
      </label>
      <Button variant="ghost" size="sm" disabled={disabled} onClick={onFromPlayhead} title={`Set the ${label.toLowerCase()} to the playhead`}>
        Playhead
      </Button>
    </span>
  )
}
