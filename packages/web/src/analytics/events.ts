/**
 * Every analytics event the app can send, and its properties. This list is
 * the whole of what's collected (README, Privacy): properties are counts,
 * fixed choices and starter scene titles only. Never names, avatars, chat,
 * room codes, recordings, players' own scene titles or any other free text.
 *
 * Game-level events are sent by the host only, so a game counts once however
 * many play it. Everything else is sent by each player for themselves.
 */

import type { GameMode, JoinRejectedMessage, Phase } from "@dubbltake/shared"
import type { MicPermissionResult } from "../audio/mic-recorder"
import type { Output, SyncResult, WizardStep } from "../mic-setup/wizard-model"
import type { JoinFailure } from "../networking/join-watch"

/** A starter scene's title, or "custom" for anyone's own scene, whose title is never sent. */
export type SceneRef = string

/** Where a player was when they left: a game phase, or a screen outside a room. */
export type Place = Phase | "landing" | "editor"

/**
 * Browser, OS, device type and referrer aren't listed: the provider adds
 * them to every event. Each event also carries `env`, the build's mode.
 */
export interface AnalyticsEvents {
  // Getting as far as playing.
  app_opened: { returning: boolean }
  landing_choice: { choice: "host" | "join" }
  mic_permission: { result: MicPermissionResult }
  mic_setup: {
    /** What opened it: the tutorial on a first visit, the tutorial replayed, or the settings cog. */
    source: "first-visit" | "tutorial-replay" | "settings"
    result: "done" | "left"
    step: WizardStep
    output: Output | null
    sync: SyncResult["kind"] | null
    latency_ms: number | null
  }
  host_result: { result: "ok" | "error" }
  join_result: { result: "ok" | JoinFailure | JoinRejectedMessage["reason"] }
  lobby_entered: { host: boolean }
  session_ended: { last_place: Place; round: number }

  // In a room.
  /** This player lost the connection to the host (not the host closing the room). */
  peer_dropped: { phase: Phase }
  /** The host closed the room, or left it. */
  host_left: { phase: Phase }

  // Playing. All but phase_entered are sent by the host only.
  phase_entered: { phase: Phase; round: number; mode: GameMode }
  /** game_number counts games in this room: 2 and up is "play again". */
  game_started: { mode: GameMode; player_count: number; rounds_planned: number; game_number: number }
  round_completed: { mode: GameMode; round: number; scene: SceneRef; player_count: number }
  game_finished: { mode: GameMode; rounds_played: number; player_count: number }
  /** Sent back to the lobby before the end. */
  game_abandoned: { mode: GameMode; round: number; phase: Phase }
  /** One per round, for all the cast together: lines to dub, lines with a take, takes made, takes cut off by time, and how long it took. */
  dubbing_summary: {
    mode: GameMode
    round: number
    scene: SceneRef
    players_cast: number
    lines: number
    recorded: number
    takes: number
    cut_short: number
    seconds: number
  }

  // Everything else.
  library_opened: { in_room: boolean; host: boolean }
  editor_opened: Record<string, never>
  scene_saved: { auto_maker: boolean; roles: number; lines: number }
  /** The host put a scene in the game: a starter scene, one of their own, or one from a file. */
  scene_added: { source: "starter" | "own" | "file" }
  download_clicked: Record<string, never>
  download_result: { result: "ok" | "error" | "unsupported" | "cancelled"; seconds: number }
  /** Once per page, when the player first changes their avatar. */
  avatar_customised: Record<string, never>
  /** Once per page per setting, on its first change. */
  settings_changed: { setting: "volume" | "mic" | "mic-volume" | "latency" }
}

export type AnalyticsEvent = keyof AnalyticsEvents

/** Any one event with its properties, for code that works out events before sending them. */
export type TrackedEvent = { [E in AnalyticsEvent]: { event: E; props: AnalyticsEvents[E] } }[AnalyticsEvent]
