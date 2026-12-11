import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react"
import {
  GAME_MODES,
  isSolo,
  MODES,
  sceneDownloads,
  startBlocker,
  type DubbingTime,
  type GameMode,
  type GameSettings,
  type GameState,
  type ScenePackage,
} from "@dubbltake/shared"
import { useClientView } from "../networking/use-game"
import { Button, Icon, Wordmark } from "../ui"
import { LastGameDubs } from "./lobby/LastGameDubs"
import { describeBlocker, modeUnfitReason } from "./lobby/lobby-model"
import { LobbyIcon } from "./lobby/lobby-icons"
import { SceneList } from "./lobby/SceneList"
import type { SceneBrowserActions } from "./lobby/browser/SceneBrowser"
import { OptionToggle } from "./lobby/OptionToggle"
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
 * scroll: logo and the Game Mode / Game Settings tabs across the top, the
 * scenes (only their list scrolls), then the Start row. The panels share one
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
        <SetupTabs settings={settings} players={state.players.length} edit={edit} update={update} />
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

/*
 * Each setting says in plain words what it does: an icon per choice, and a
 * short hint under the toggle for the picked one (the others on hover). New
 * players don't know a scene's characters are shared out, or what's timed.
 * "vote" is the players picking their roles (RoleAssignment.tsx), so it
 * reads "Pick" here, matching "Pick your roles" in the game.
 */
const ROLE_OPTIONS = [
  { value: "vote", label: "Pick", icon: <LobbyIcon name="hand" size={16} />, hint: "Players pick their own roles" },
  { value: "random", label: "Random", icon: <Icon name="dice" size={16} />, hint: "Roles are dealt at random" },
] as const
/**
 * Recording is timed or not; players don't care how long the timer is, so a
 * timed game always gets the default length. A room on another length (from
 * before this was a toggle) still reads as Timed.
 */
type RecordingChoice = "timed" | "untimed"
const RECORDING_OPTIONS = [
  { value: "timed", label: "Timed", icon: <LobbyIcon name="stopwatch" size={16} />, hint: "Record before time runs out" },
  { value: "untimed", label: "Untimed", icon: <LobbyIcon name="infinity" size={16} />, hint: "Finish when you're ready" },
] as const
const TIMED_DUBBING: DubbingTime = "normal"

interface SettingsProps {
  settings: GameSettings
  /** The host's change handler, or null for everyone else (shown, not editable). */
  edit: <T>(fn: (value: T) => void) => ((value: T) => void) | null
  update: (change: Partial<GameSettings>) => void
}

interface SetupTabsProps extends SettingsProps {
  players: number
}

type SetupTab = "mode" | "settings"
const SETUP_TABS: { id: SetupTab; label: string }[] = [
  { id: "mode", label: "Game Mode" },
  { id: "settings", label: "Game Settings" },
]

/**
 * Game Mode and Game Settings share one tinted band across the top panel,
 * picked by two folder tabs standing on it. Both panes sit in the same grid
 * cell, the hidden one only made invisible, so the band is always as big as
 * the larger of the two and flipping tabs never moves anything around it.
 * It opens on Game Mode every time; each player flips it for themselves.
 */
function SetupTabs({ settings, players, edit, update }: SetupTabsProps) {
  const [tab, setTab] = useState<SetupTab>("mode")
  const tabs = useRef<(HTMLButtonElement | null)[]>([])

  /** Left and right arrows move between the tabs, as in any tab list. */
  const onKeyDown = (e: ReactKeyboardEvent, index: number) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    const next = SETUP_TABS[(index + (e.key === "ArrowRight" ? 1 : SETUP_TABS.length - 1)) % SETUP_TABS.length]
    setTab(next.id)
    tabs.current[SETUP_TABS.indexOf(next)]?.focus()
  }

  return (
    <div className="lb-setup">
      <div className="lb-tabs" role="tablist" aria-label="Game setup">
        {SETUP_TABS.map(({ id, label }, index) => (
          <button
            key={id}
            ref={(el) => {
              tabs.current[index] = el
            }}
            type="button"
            role="tab"
            id={`lb-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`lb-pane-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={`lb-tab${tab === id ? " is-on" : ""}`}
            onClick={() => setTab(id)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="lb-panes">
        <div
          role="tabpanel"
          id="lb-pane-mode"
          aria-labelledby="lb-tab-mode"
          className={`lb-pane${tab === "mode" ? " is-shown" : ""}`}
          inert={tab !== "mode"}
        >
          <ModePicker value={settings.mode} players={players} onChange={edit((mode: GameMode) => update({ mode }))} />
        </div>
        <div
          role="tabpanel"
          id="lb-pane-settings"
          aria-labelledby="lb-tab-settings"
          className={`lb-pane lb-settings${tab === "settings" ? " is-shown" : ""}`}
          inert={tab !== "settings"}
        >
          <SettingsRows settings={settings} edit={edit} update={update} />
        </div>
      </div>
    </div>
  )
}

/** Game settings, side by side at the left (stacked on a phone), each an icon and name over a toggle and its hint. */
function SettingsRows({ settings, edit, update }: SettingsProps) {
  return (
    <div className="lb-settings-rows">
      {/* Solo voices every role, so there's nothing to assign. */}
      {!isSolo(settings.mode) && (
        <Setting icon={<LobbyIcon name="people" />} name="Roles">
          <OptionToggle
            label="Roles"
            options={ROLE_OPTIONS}
            value={settings.roleAssignment}
            onChange={edit((roleAssignment: GameSettings["roleAssignment"]) => update({ roleAssignment }))}
          />
        </Setting>
      )}
      {/*
        Time to vote (the Pace setting) is no longer offered: players didn't
        know what it meant. The game still has it (shared/src/pace.ts), at its
        default of normal, so it can come back in some form.
      */}
      <Setting icon={<Icon name="mic" size={20} />} name="Recording">
        <OptionToggle
          label="Recording"
          options={RECORDING_OPTIONS}
          value={settings.dubbingTime === "unlimited" ? "untimed" : "timed"}
          onChange={edit((choice: RecordingChoice) => update({ dubbingTime: choice === "untimed" ? "unlimited" : TIMED_DUBBING }))}
        />
      </Setting>
    </div>
  )
}

/** One setting: its icon and name, then its toggle. */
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

/** Every mode in one row, greying out modes still to come (WIP) and modes that don't fit the room's player count. */
function ModePicker({ value, players, onChange }: { value: GameMode; players: number; onChange: ((mode: GameMode) => void) | null }) {
  return (
    <div className={`lb-modes${onChange ? "" : " is-readonly"}`} role="radiogroup" aria-label="Game Mode" aria-readonly={!onChange}>
      {GAME_MODES.map((mode) => {
        const info = MODES[mode]
        const on = mode === value
        const unfit = modeUnfitReason(mode, players)
        const disabled = !info.available || (unfit !== null && !on) || (!onChange && !on)
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={on}
            className={`lb-mode${on ? " is-on" : ""}`}
            disabled={disabled}
            title={unfit ?? (info.available ? undefined : "Coming in a future update")}
            onClick={() => onChange && !on && !unfit && onChange(mode)}
          >
            <span className="lb-mode-emoji" aria-hidden="true">
              {MODE_EMOJI[mode]}
            </span>
            <span className="lb-mode-text">
              <span className="lb-mode-name">{info.name}</span>
              {unfit ? (
                <span className="lb-mode-players is-reason">{unfit}</span>
              ) : (
                <span className="lb-mode-players" aria-label={playerRange(info)}>
                  {playerCount(info)}
                  <LobbyIcon name="people" size={12} />
                </span>
              )}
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

