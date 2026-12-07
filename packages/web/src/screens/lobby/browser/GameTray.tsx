import { useEffect, useRef, useState } from "react"
import { MAX_SCENE_VOTES, MAX_SCENES } from "@dubbltake/shared"
import { useLibraryUi, useThumbnail } from "../../../library/library-ui"
import { Icon } from "../../../ui"
import { SceneThumb } from "../SceneThumb"
import type { BrowserScene } from "./browser-model"

/**
 * The "In the game" tray along the bottom of the Scene library, for
 * everyone once a scene is picked: MAX_SCENES numbered slots, filled in
 * round order, so it shows which scenes are picked and in what order, not
 * just how many. The host can take each filled slot out. Reordering is in
 * the lobby's scene list.
 */
export function GameTray({
  chosen,
  sceneOf,
  nudges,
  onRemove,
}: {
  /** Scene hashes in the game, round 1 first. */
  chosen: readonly string[]
  /** A scene by hash, for its picture and name, if it's listed. */
  sceneOf: (sceneHash: string) => BrowserScene | undefined
  /** Tries to add with the game full: each one shakes the count, which says why. */
  nudges: number
  /** The host's: takes a scene out. Players see the tray without it. */
  onRemove?: (sceneHash: string) => void
}) {
  const full = chosen.length >= MAX_SCENES
  return (
    <footer className="sb-tray" aria-label="In the game">
      <span className="sb-tray-label">In the game</span>
      <ol className="sb-slots">
        {Array.from({ length: MAX_SCENES }, (_, i) => {
          const hash = chosen[i]
          return hash ? (
            <TraySlot key={hash} index={i} scene={sceneOf(hash)} onRemove={onRemove && (() => onRemove(hash))} />
          ) : (
            <li key={`empty-${i}`} className="sb-slot is-empty" aria-label={`Round ${i + 1}: empty`}>
              <span className="sb-slot-pic">
                <span className="sb-slot-num">{i + 1}</span>
              </span>
            </li>
          )
        })}
      </ol>
      {/* Re-keyed on each try to add with the game full, so its shake plays again. */}
      <span key={nudges} className={`sb-count${full ? " is-full" : ""}${nudges > 0 ? " is-nudged" : ""}`} role="status" title={full ? `The game is full: ${MAX_SCENES} scenes at most. Take one out to add another.` : undefined}>
        {chosen.length}/{MAX_SCENES}
      </span>
    </footer>
  )
}

function TraySlot({ index, scene, onRemove }: { index: number; scene: BrowserScene | undefined; onRemove?: () => void }) {
  const ui = useLibraryUi()
  const loaded = useThumbnail(scene?.thumbnail ? null : ui, scene?.thumbnailSha256 ?? undefined, scene?.source === "room" ? "room" : "library")
  const name = scene?.title ?? `Scene ${index + 1}`
  return (
    <li className="sb-slot" aria-label={`Round ${index + 1}: ${name}`}>
      <span className="sb-slot-pic">
        <SceneThumb className="sb-slot-thumb" src={scene?.thumbnail ?? loaded} missing="film" />
        <span className="sb-slot-num">{index + 1}</span>
        {onRemove && (
          <button type="button" className="sb-slot-remove" aria-label={`Take ${name} out of the game`} onClick={onRemove}>
            <Icon name="close" size={12} />
          </button>
        )}
      </span>
      <span className="sb-slot-name">{name}</span>
    </li>
  )
}

/** How long a vote's callout stays up. */
const CALLOUT_MS = 1600

/**
 * A player's bar along the bottom: how many scene votes they have left, as
 * dots and words. Each vote, vote taken back, or try with none left pops a
 * big callout over the bar ("Voted! 2 left"), and the dot that changed
 * pops too, so the change is seen, not just made.
 */
export function VoteBar({ left, nudge }: { left: number; nudge: number }) {
  const used = MAX_SCENE_VOTES - left
  const [callout, setCallout] = useState<{ key: number; text: string; tone: "vote" | "back" | "out" } | null>(null)
  const was = useRef({ left, nudge })
  useEffect(() => {
    const before = was.current
    was.current = { left, nudge }
    let next: { text: string; tone: "vote" | "back" | "out" } | null = null
    if (nudge !== before.nudge) next = { text: "No votes left: take one back first", tone: "out" }
    else if (left < before.left) next = { text: left === 0 ? `Voted! That's all ${MAX_SCENE_VOTES}` : `Voted! ${left} left`, tone: "vote" }
    else if (left > before.left) next = { text: `Vote taken back: ${left} left`, tone: "back" }
    if (!next) return
    setCallout({ key: Date.now(), ...next })
    const timer = window.setTimeout(() => setCallout(null), CALLOUT_MS)
    return () => window.clearTimeout(timer)
  }, [left, nudge])

  return (
    <footer className="sb-votebar" aria-label="Your votes">
      {callout && (
        <span key={callout.key} className={`sb-vote-callout is-${callout.tone}`} role="status">
          {callout.text}
        </span>
      )}
      <span className="sb-vote-dots" aria-hidden="true">
        {Array.from({ length: MAX_SCENE_VOTES }, (_, i) => (
          <span key={`${i}-${i < used}`} className={`sb-vote-dot${i < used ? " is-used" : ""}`} />
        ))}
      </span>
      <span className="sb-votebar-left">{left === 0 ? "No votes left" : left === 1 ? "1 vote left" : `${left} votes left`}</span>
      <span className="sb-votebar-note">The host picks the scenes</span>
    </footer>
  )
}
