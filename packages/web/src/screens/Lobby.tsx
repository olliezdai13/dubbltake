import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  DEFAULT_SETTINGS,
  GAME_MODES,
  isSolo,
  MODES,
  PACE_LEVELS,
  sceneDownloads,
  startBlocker,
  type DubbingTime,
  type GameMode,
  type GameSettings,
  type GameState,
  type PaceLevel,
  type ScenePackage,
} from "@dubbltake/shared"
import { useClientView } from "../networking/use-game"
import { Button, Icon, Wordmark } from "../ui"
import { LastGameDubs } from "./lobby/LastGameDubs"
import { describeBlocker, LEVEL_NAMES } from "./lobby/lobby-model"
import { LobbyIcon } from "./lobby/lobby-icons"
import { SceneList } from "./lobby/SceneList"
import type { SceneBrowserActions } from "./lobby/browser/SceneBrowser"
import { OptionStepper } from "./lobby/OptionStepper"
import type { ScreenProps } from "./screen-props"
import "./lobby/lobby.css"

export interface LobbyProps extends ScreenProps {
  /** Host only: adds a scene, read and checked, to the lobby's scenes. */
  onAddScene?: (pkg: ScenePackage) => void
  /** Clients only: tries the scene downloads that failed again. */
  onRetrySceneDownload?: () => void
  /** The Scene Browser's public scenes for everyone, and for the host, adding scenes to the game. */
  sceneBrowser?: SceneBrowserActions
  /** Leaving the room: for the host that closes it for everyone (the same as the settings cog's leave). */
  onLeave?: () => void
}

/**
 * Lobby & setup. The host picks the mode, the scenes (one per round) and the
 * settings; everyone else sees every change live. Players, their downloads, the
 * room code and chat are in the frame (room/GameRoom.tsx).
 *
 * The stage is split into panels, like a comic page, that fill it and never
 * scroll: logo and Game Mode across the top, the scenes (only their list
 * scrolls), the Game settings drawer, then the Start row. The panels share one
 * set of thick Ink rules that run edge to edge and meet in clean joins. The
 * logo is centred, with the way out ("Close lobby" for the host, "Leave" for
 * everyone else) in the top-left corner. After a game, the Start row's left end
 * has the last game's dubs (LastGameDubs).
 *
 * On a phone (lobby.css, "Phones") the lobby scrolls as a whole, with the Start
 * row stuck to the bottom of the stage.
 */
export function Lobby({ client, state, ownId, submit, scenes, onAddScene, onRetrySceneDownload, sceneBrowser, onLeave }: LobbyProps) {
  const { dubs, thumbnails, manifests } = useClientView(client)
  const own = state.players.find((p) => p.id === ownId)
  const isHost = own?.isHost ?? false
  const update = (change: Partial<GameSettings>) => submit({ type: "UPDATE_SETTINGS", settings: change })
  const edit = <T,>(fn: (value: T) => void) => (isHost ? fn : null)
  const { settings } = state

  return (
    <div className="lb">
      <header className="lb-top">
        {onLeave && <ExitButton isHost={isHost} onLeave={onLeave} />}
        <h2 className="lb-logo">
          <Wordmark size="md" />
        </h2>
        <section className="lb-modes-wrap" aria-label="Game Mode">
          <span className="lb-label">Game Mode</span>
          <ModePicker value={settings.mode} onChange={edit((mode: GameMode) => update({ mode }))} />
        </section>
      </header>

      <SceneList
        state={state}
        own={own}
        local={scenes}
        thumbnails={thumbnails}
        manifests={manifests}
        onChange={edit((list: GameSettings["scenes"]) => update({ scenes: list }))}
        onAddScene={isHost ? onAddScene : undefined}
        onRetry={onRetrySceneDownload}
        sceneBrowser={sceneBrowser}
        onVoteScene={isHost ? undefined : (sceneHash, vote) => submit({ type: "VOTE_SCENE", sceneHash, vote })}
      />

      <SettingsDrawer settings={settings} edit={edit} update={update} />

      <StartRow
        state={state}
        isHost={isHost}
        onStart={() => submit({ type: "START_GAME" })}
        lastGame={<LastGameDubs dubs={dubs} getTake={client.getTake} />}
      />
    </div>
  )
}

/**
 * The lobby's way out, styled like the Room Code chip and mirroring its
 * corner. "Leave" goes straight back to the start. "Close lobby" ends the
 * room for everyone, so it asks once in place first: the button turns red
 * and the next click closes it. A click elsewhere or Escape backs out.
 */
function ExitButton({ isHost, onLeave }: { isHost: boolean; onLeave: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!confirming) return
    const onDown = (e: PointerEvent) => {
      if (!button.current?.contains(e.target as Node)) setConfirming(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setConfirming(false)
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [confirming])

  const label = !isHost ? "Leave" : confirming ? "Sure? Close it" : "Close lobby"
  return (
    <button
      ref={button}
      type="button"
      className={`dt-room-chip lb-exit${confirming ? " is-confirming" : ""}`}
      title={isHost ? "Close the room for everyone" : "Leave the room"}
      onClick={() => (isHost && !confirming ? setConfirming(true) : onLeave())}
    >
      <Icon name="return" size={16} />
      <span className="lb-exit-label" aria-live="polite">
        {label}
      </span>
    </button>
  )
}

const ROLE_OPTIONS = [
  { value: "vote", label: "Vote" },
  { value: "random", label: "Random" },
] as const
const LEVEL_OPTIONS = PACE_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level] }))
/** Solo can also record with no time limit. */
const SOLO_RECORD_OPTIONS = [...LEVEL_OPTIONS, { value: "unlimited" as const, label: "No limit" }]

const OPEN_KEY = "dt-lobby-settings-open"

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === "1"
  } catch {
    return false
  }
}

/** How long the drawer takes to open (--dur in tokens.css), after which it's scrolled into view. */
const OPEN_MS = 220

/**
 * Game settings: a drawer across the full width of the stage, just above
 * the Start row. Its bar opens and shuts it; open, each setting gets a
 * stepper. It's the same on every screen size, and each player's browser
 * remembers whether they left it open. On a phone, where the lobby scrolls
 * as a whole, opening it scrolls down until all of it shows above the
 * sticky Start row.
 */
function SettingsDrawer({
  settings,
  edit,
  update,
}: {
  settings: GameSettings
  edit: <T>(fn: (value: T) => void) => ((value: T) => void) | null
  update: (change: Partial<GameSettings>) => void
}) {
  const [open, setOpen] = useState(readOpen)
  const section = useRef<HTMLElement>(null)
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(OPEN_KEY, next ? "1" : "0")
    } catch {
      // Remembering it is only a nicety.
    }
    if (next) setTimeout(() => revealDrawer(section.current), OPEN_MS)
  }

  return (
    <section ref={section} className={`lb-settings${open ? " is-open" : ""}`} aria-label="Game settings">
      <button type="button" className="lb-settings-bar" aria-expanded={open} aria-controls="lb-settings-body" onClick={toggle}>
        <span className="lb-label">Game settings</span>
        <span className="lb-settings-chevron" aria-hidden="true">
          <Icon name="next" size={18} />
        </span>
      </button>
      <div id="lb-settings-body" className="lb-settings-body" inert={!open}>
        <div className="lb-settings-rows">
          {/* Solo voices every role, so there's nothing to assign. */}
          {!isSolo(settings.mode) && (
            <Setting icon={<LobbyIcon name="people" />} name="Role assignment">
              <OptionStepper
                label="Role assignment"
                options={ROLE_OPTIONS}
                defaultValue={DEFAULT_SETTINGS.roleAssignment}
                value={settings.roleAssignment}
                onChange={edit((roleAssignment: GameSettings["roleAssignment"]) => update({ roleAssignment }))}
              />
            </Setting>
          )}
          <Setting icon={<LobbyIcon name="stopwatch" />} name="Time to vote">
            <OptionStepper
              label="Time to vote"
              options={LEVEL_OPTIONS}
              defaultValue={DEFAULT_SETTINGS.pace}
              value={settings.pace}
              onChange={edit((pace: PaceLevel) => update({ pace }))}
            />
          </Setting>
          <Setting icon={<Icon name="mic" size={20} />} name="Time to record">
            <OptionStepper
              label="Time to record"
              options={isSolo(settings.mode) ? SOLO_RECORD_OPTIONS : LEVEL_OPTIONS}
              defaultValue={DEFAULT_SETTINGS.dubbingTime}
              value={settings.dubbingTime}
              onChange={edit((dubbingTime: DubbingTime) => update({ dubbingTime }))}
            />
          </Setting>
        </div>
      </div>
    </section>
  )
}

/**
 * Scrolls the open drawer fully into view, if it runs off the bottom. A
 * sticky Start row (phones) covers the bottom of the view, so the drawer
 * keeps that much clear of it.
 */
function revealDrawer(el: HTMLElement | null) {
  if (!el) return
  const foot = el.parentElement?.querySelector<HTMLElement>(".lb-foot")
  const covered = foot && getComputedStyle(foot).position === "sticky" ? foot.offsetHeight : 0
  el.style.scrollMarginBottom = `${covered}px`
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  el.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" })
}

/** One setting in the drawer: its icon and name, then its stepper. */
function Setting({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <div className="lb-setting">
      <span className="lb-setting-name">
        <span className="lb-setting-icon">{icon}</span>
        {name}
      </span>
      {children}
    </div>
  )
}

const MODE_EMOJI: Record<GameMode, string> = { collaborate: "🤝", versus: "⚔️", "team-versus": "👥", solo: "🎤" }

function playerCount({ minPlayers, maxPlayers }: { minPlayers: number; maxPlayers: number }): string {
  return minPlayers === maxPlayers ? `${minPlayers}` : `${minPlayers}-${maxPlayers}`
}

function playerRange(info: { minPlayers: number; maxPlayers: number }): string {
  return `${playerCount(info)} player${info.maxPlayers === 1 ? "" : "s"}`
}

/** Every mode in one row, with the ones still to come greyed out and marked WIP. */
function ModePicker({ value, onChange }: { value: GameMode; onChange: ((mode: GameMode) => void) | null }) {
  return (
    <div className={`lb-modes${onChange ? "" : " is-readonly"}`} role="radiogroup" aria-label="Game Mode" aria-readonly={!onChange}>
      {GAME_MODES.map((mode) => {
        const info = MODES[mode]
        const on = mode === value
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={on}
            className={`lb-mode${on ? " is-on" : ""}`}
            disabled={!info.available || (!onChange && !on)}
            title={info.available ? undefined : "Coming in a future update"}
            onClick={() => onChange && !on && onChange(mode)}
          >
            <span className="lb-mode-emoji" aria-hidden="true">
              {MODE_EMOJI[mode]}
            </span>
            <span className="lb-mode-text">
              <span className="lb-mode-name">{info.name}</span>
              <span className="lb-mode-players" aria-label={playerRange(info)}>
                {playerCount(info)}
                <LobbyIcon name="people" size={12} />
              </span>
            </span>
            {!info.available && <span className="lb-mode-wip">WIP</span>}
          </button>
        )
      })}
    </div>
  )
}

/** The host's Start button, with why it can't start yet; everyone else waits for it. `lastGame` sits at the left end. */
function StartRow({ state, isHost, onStart, lastGame }: { state: GameState; isHost: boolean; onStart: () => void; lastGame: ReactNode }) {
  const blocker = startBlocker(state)
  const host = state.players.find((p) => p.isHost)
  const waiting = blocker === "downloading" ? state.players.filter((p) => sceneDownloads(p, state.settings).ready < state.settings.scenes.length) : []

  if (!isHost) {
    return (
      <footer className="lb-foot">
        {lastGame}
        <span className="lb-waiting">
          <span className="lb-waiting-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          Waiting for {host?.name ?? "the host"} to start
        </span>
      </footer>
    )
  }
  return (
    <footer className="lb-foot">
      {lastGame}
      {blocker && (
        <span className="lb-blocker" role="status">
          {describeBlocker(blocker, state)}
          {waiting.length > 0 && `: ${waiting.map((p) => p.name).join(", ")}`}
        </span>
      )}
      <Button size="lg" variant="mint" icon="play" className="lb-start-btn" disabled={blocker !== null} onClick={onStart}>
        Start game
      </Button>
    </footer>
  )
}

