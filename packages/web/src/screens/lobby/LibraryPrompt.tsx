import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { VIDEO_QUALITIES, type GameState } from "@dubbltake/shared"
import type { VersionPrompt, VersionSide } from "../../library/library-hub"
import { useHubView, useLibraryUi } from "../../library/library-ui"
import { playSfx } from "../../sfx/sfx"
import { Button } from "../../ui"
import { formatClock } from "../format"
import { formatDateTime, formatSize } from "./browser/browser-model"
import "./library-prompt.css"

/**
 * Another version of a scene the player already has (same id, different scene):
 * both side by side, what differs picked out and the newer one marked, then
 * Replace, Keep both or Skip. One at a time, over everything, including the
 * Scene Browser.
 */
export function LibraryPromptDialog() {
  const ui = useLibraryUi()
  const { prompt } = useHubView(ui?.hub)
  if (!ui || !prompt) return null
  return <VersionDialog prompt={prompt} onAnswer={(choice, forAll) => ui.hub.answer(choice, forAll)} />
}

export function VersionDialog({ prompt, onAnswer }: { prompt: VersionPrompt; onAnswer: (choice: "replace" | "keep-both" | "skip", forAll: boolean) => void }) {
  const titleId = useId()
  const [forAll, setForAll] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef(onAnswer)
  useEffect(() => {
    latest.current = onAnswer
  })
  // Focus moves in; Escape skips, the safe choice (nothing changes).
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".lv-primary")?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      latest.current("skip", false)
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [prompt])

  const mine = prompt.mine[0]
  const several = prompt.mine.length > 1
  const answer = (choice: "replace" | "keep-both" | "skip") => {
    playSfx("clack")
    onAnswer(choice, forAll)
  }
  // The newer one is the suggestion: replace with a newer copy, keep yours over an older one.
  const suggestReplace = prompt.newer !== "mine"

  return createPortal(
    <div className="lv-backdrop">
      <div className="lv" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box}>
        <header className="lv-head">
          <p className="lv-kicker">{kicker(prompt.from)}</p>
          <h2 className="lv-title" id={titleId}>
            You have another version of <span className="lv-name">{prompt.incoming.title}</span>
          </h2>
        </header>
        <div className="lv-sides">
          <Side label={several ? `Yours (${prompt.mine.length} versions)` : "Yours"} side={mine} other={prompt.incoming} newer={prompt.newer === "mine"} />
          <Side label={incomingLabel(prompt.from)} side={prompt.incoming} other={mine} newer={prompt.newer === "incoming"} />
        </div>
        {prompt.newer === null && <p className="lv-note">Can&apos;t tell which is newer: one of them doesn&apos;t say when it was made.</p>}
        {prompt.more > 0 && (
          <label className="lv-all">
            <input type="checkbox" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />
            <span>Do the same for the rest</span>
          </label>
        )}
        <div className="lv-actions">
          <Button variant="ghost" size="sm" onClick={() => answer("skip")}>
            Skip
          </Button>
          <Button variant={suggestReplace ? "ghost" : "mint"} size="sm" className={suggestReplace ? undefined : "lv-primary"} onClick={() => answer("keep-both")}>
            Keep both
          </Button>
          <Button variant={suggestReplace ? "mint" : "ghost"} size="sm" className={suggestReplace ? "lv-primary" : undefined} onClick={() => answer("replace")}>
            Replace {several ? "mine" : "yours"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Where the incoming version is from: "Importing" (files), "Keeping" (a game's scene) or who's sharing it. */
function kicker(from: string): string {
  return from === "Importing" ? "Adding scenes" : from === "Keeping" ? "Keeping a scene" : `Getting scenes from ${from}`
}
function incomingLabel(from: string): string {
  return from === "Importing" ? "This file" : from === "Keeping" ? "From the game" : `From ${from}`
}

function Side({ label, side, other, newer }: { label: string; side: VersionSide; other: VersionSide; newer: boolean }) {
  const rows: [string, string, boolean][] = [
    ["Modified", formatDateTime(side.modifiedAt), side.modifiedAt !== other.modifiedAt],
    ["Lines", String(side.lines), side.lines !== other.lines],
    ["Roles", String(side.roles), side.roles !== other.roles],
    ["Length", formatClock(side.durationMs / 1000), Math.round(side.durationMs / 1000) !== Math.round(other.durationMs / 1000)],
    ["Quality", side.quality ? VIDEO_QUALITIES[side.quality].label : "Unknown", side.quality !== other.quality],
    ["Size", formatSize(side.bytes), formatSize(side.bytes) !== formatSize(other.bytes)],
  ]
  return (
    <section className={`lv-side${newer ? " is-newer" : ""}`} aria-label={label}>
      <h3 className="lv-side-title">
        {label}
        {newer && <span className="lv-newer">Newer</span>}
      </h3>
      <dl className="lv-rows">
        {rows.map(([name, value, differs]) => (
          <div key={name} className={differs ? "is-different" : undefined}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Keeps players' names current for the room's scenes: a scene got from someone says "Shared by" them. */
export function LibraryRoomEffects({ state }: { state: GameState }) {
  const ui = useLibraryUi()
  // As a string, so it only changes when a name does, not on every state.
  const names = JSON.stringify(state.players.map((p) => [p.id, p.name]))
  useEffect(() => {
    ui?.room?.setNames(new Map(JSON.parse(names) as [string, string][]))
  }, [ui, names])
  return null
}
