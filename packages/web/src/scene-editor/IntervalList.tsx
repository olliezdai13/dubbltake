/**
 * Every line in the scene, in order, beside the video. Click one to select
 * it (again to deselect). Lock a line you're happy with: it can't be
 * selected any more, and dragging on top of it in the timeline makes a new
 * line instead, which helps with overlapping speech. "Add" drops a line at
 * the playhead for typing its times by hand.
 */

import type { SceneClip, SceneRole } from "@dubbltake/shared"
import { Button, Icon } from "../ui"
import { formatTime } from "./timeline-model"

interface IntervalListProps {
  clips: readonly SceneClip[]
  roles: readonly SceneRole[]
  colorFor: (roleId: string) => string
  selectedId: string | null
  locked: ReadonlySet<string>
  /** Clip ids with a problem that would stop export. */
  flagged: ReadonlySet<string>
  onToggle: (id: string) => void
  onLock: (id: string, locked: boolean) => void
  onAdd: () => void
  onDetect: () => void
}

export function IntervalList(props: IntervalListProps) {
  const { clips, roles, colorFor, selectedId, locked, flagged } = props
  const roleName = new Map(roles.map((r) => [r.id, r.name]))

  return (
    <section className="ed-list" aria-label="Lines">
      <header className="ed-list-head">
        <h3 className="ed-heading">
          Lines <span className="ed-count">{clips.length}</span>
        </h3>
        <Button variant="mint" size="sm" icon="plus" onClick={props.onAdd} title="Add a line at the playhead">
          Add
        </Button>
      </header>
      {clips.length === 0 ? (
        <div className="ed-list-empty">
          <p>No lines yet. Drag across the timeline where someone speaks, or add one at the playhead.</p>
          <Button variant="ghost" size="sm" icon="wave" onClick={props.onDetect}>
            Find lines in the voices
          </Button>
        </div>
      ) : (
        <ol className="ed-list-items">
          {clips.map((clip, i) => {
            const isLocked = locked.has(clip.id)
            const isSelected = clip.id === selectedId
            return (
              <li
                key={clip.id}
                className={["ed-list-item", isSelected && "is-selected", isLocked && "is-locked"].filter(Boolean).join(" ")}
              >
                <button
                  type="button"
                  className="ed-list-select"
                  disabled={isLocked}
                  aria-pressed={isSelected}
                  onClick={() => props.onToggle(clip.id)}
                >
                  <span className="ed-list-num" style={{ background: colorFor(clip.roleId) }}>
                    {i + 1}
                  </span>
                  <span className="ed-list-text">
                    <span className="ed-list-role">
                      {roleName.get(clip.roleId) || "No role"}
                      {flagged.has(clip.id) && <span className="ed-flag" title="Needs fixing before export">!</span>}
                    </span>
                    <span className={`ed-list-line${clip.line ? "" : " is-empty"}`}>{clip.line || "No line yet"}</span>
                  </span>
                  <span className="ed-list-time">{formatTime(clip.startMs)}</span>
                </button>
                <button
                  type="button"
                  className="ed-lock"
                  aria-pressed={isLocked}
                  aria-label={isLocked ? `Unlock line ${i + 1}` : `Lock line ${i + 1}`}
                  title={isLocked ? "Unlock" : "Lock: can't be selected, and you can draw new lines over it"}
                  onClick={() => props.onLock(clip.id, !isLocked)}
                >
                  <Icon name={isLocked ? "lock" : "unlock"} size={18} />
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
