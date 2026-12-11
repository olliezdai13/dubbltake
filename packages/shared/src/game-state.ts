/**
 * Host-authoritative game state. The host's reducer is the only thing that ever
 * produces a new GameState; every client just renders whatever snapshot it last
 * received.
 *
 * A game is a list of rounds, one per scene the host picked. Each round runs
 * through the same phases (phases.ts):
 *
 *   watching → role-selection → dubbing → reveal → voting → round-results
 *
 * then the next round's watching, or final-results after the last, then back to
 * the lobby. The fields for the round in progress sit at the top level;
 * finished rounds are kept in `rounds`, takes included, for the final results
 * and downloads.
 */

import type { AvatarSpec } from "./avatar.js"

import { defaultDubbingTime, MODES, type GameMode } from "./modes.js"
import type { DubbingTime, PaceLevel } from "./pace.js"
import { sortClips, type SceneClip, type SceneManifest } from "./scene.js"
import type { Trophy } from "./trophies.js"
import type { RoundVote } from "./voting.js"

export type Phase =
  | "lobby"
  /** Everyone watches the round's scene with its original voices. */
  | "watching"
  /** Roles are voted for, or dealt at random and shown. */
  | "role-selection"
  /** Cast players record their lines. Finishing, or spectating, means waiting; that's per player, not a phase. */
  | "dubbing"
  /** Everyone watches the finished dub together. */
  | "reveal"
  /** Players vote for the round's best player. */
  | "voting"
  /** The round's votes and points, and the running totals. */
  | "round-results"
  /** After the last round: winners, trophies and downloads. */
  | "final-results"

/**
 * When the phase in progress was entered, and when its content starts and
 * ends, on the host's clock (ms since epoch). `enteredAt` to `startsAt` is
 * the transition lead-in, which screens can animate however they like. The
 * host moves on at `endsAt` (null: only when something happens, as in the
 * lobby), or sooner if the phase is done early (phases.ts).
 */
export interface PhaseTiming {
  enteredAt: number
  startsAt: number
  endsAt: number | null
}

/**
 * A player's id for the whole game. Unlike a connection's id, it survives
 * the player dropping and re-joining.
 */
export type PlayerId = string

export interface Player {
  id: PlayerId
  name: string
  avatar: AvatarSpec
  isHost: boolean
  connected: boolean
  /**
   * Hash of the secret key that lets this player re-join as themselves. Only
   * the player knows the key, so sharing the hash with everyone is safe, and it
   * lets any future host check a returning player. Null for the host.
   */
  keyHash: string | null
  /**
   * This player's copy of each chosen scene, by scene hash. A scene with no
   * entry hasn't started downloading. Only chosen scenes are listed.
   */
  scenes: Record<string, SceneStatus>
}

/**
 * A player's copy of a chosen scene. Clients fetch it from the host over
 * the file channel and report progress; the host always has it.
 */
export type SceneStatus =
  /** The download hasn't started. */
  | { state: "waiting" }
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "failed" }

/**
 * A scene the host picked. Identified by its scene hash, so clients fetch
 * exactly this version. What the game needs to know about it is copied in,
 * so players can see what's coming before the download finishes.
 */
export interface SelectedScene {
  sceneHash: string
  title: string
  /** Length of the scene, so the host knows when a playback ends. */
  durationMs: number
  /** Roles that have at least one clip, in scene order. Roles without lines aren't cast. */
  roles: DubbableRole[]
  /** Length of each dubbable line, by clip id, for the dubbing time and trophies. */
  lineMs: Record<string, number>
  /**
   * Where players get it. "starter": from the starter scenes host, falling
   * back to the host. Absent: the host's own file, only ever from the host,
   * so its hash never reaches our servers.
   */
  origin?: SceneOrigin
}

export type SceneOrigin = "starter"

export interface DubbableRole {
  id: string
  name: string
  /** Its clips' ids, in scene order. At least one. The host checks takes against these. */
  clipIds: string[]
}

/**
 * A take the host has received for one clip. The audio is a file, fetched
 * by its hash over the files channel; only this reference goes in the state.
 */
export interface DubRef {
  playerId: PlayerId
  sha256: string
  bytes: number
  /** Scene time of the take's first sample, in ms. */
  sceneStartMs: number
  /** How many takes the player made of this line, for the trophies. */
  takeCount: number
  /** False if recording was cut short by the deadline. */
  complete: boolean
}

/** Who voices one role. Every role goes to a player. */
export interface RoleCasting {
  roleId: string
  playerId: PlayerId
}

/**
 * The roles a player would like to dub, as they stand. It's sent on every
 * tick, so everyone sees it live.
 */
export interface RoleBallot {
  roleIds: string[]
  /** They've locked it in. Counts towards ending the vote early; ticking again clears it. */
  done: boolean
}

export interface RoleVote {
  /**
   * By player id. A player with no entry hasn't touched their ballot. When
   * the vote ends, every ballot counts as it stands, locked in or not.
   */
  ballots: Record<string, RoleBallot>
  /**
   * False while players vote. True once the vote has ended and the roles
   * are cast: the phase then shows the cast for a moment before dubbing,
   * and ballots are no longer taken.
   */
  closed: boolean
}

/**
 * The scene playing for everyone at the same moment. Host clock, ms since
 * epoch: the scene's first frame plays at startsAt, and it's over at endsAt.
 */
export interface SharedPlayback {
  startsAt: number
  endsAt: number
}

/** Everyone watching the original scene together. Its playback matches the phase's timing. */
export interface WatchAlong extends SharedPlayback {
  /**
   * Players who want to skip the rest, in the order they voted. A player
   * who drops keeps their vote, so it's back if they re-join, but only
   * connected players count. A player who leaves loses it.
   */
  skipVotes: PlayerId[]
}

/** Where a shared playback is at a given moment on the host's clock. */
export interface PlaybackPosition {
  stage: "before" | "playing" | "over"
  /** Scene time that should be playing, in seconds: 0 before the start, the scene's end once over. */
  sceneSec: number
  /** Whole seconds until the start, rounded up, for a countdown. 0 once started. */
  secondsToStart: number
}

export function playbackPosition(playback: SharedPlayback, hostNow: number): PlaybackPosition {
  const durationSec = (playback.endsAt - playback.startsAt) / 1000
  const sec = (hostNow - playback.startsAt) / 1000
  if (sec < 0) return { stage: "before", sceneSec: 0, secondsToStart: Math.ceil(-sec) }
  if (sec >= durationSec) return { stage: "over", sceneSec: durationSec, secondsToStart: 0 }
  return { stage: "playing", sceneSec: sec, secondsToStart: 0 }
}

/** The reactions players can send during the reveal. */
export const REACTION_EMOJIS = ["😂", "🤣", "😮", "😍", "👏", "🔥", "💀", "😬"] as const
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number]

export interface Reaction {
  /** Counts up through the reveal. */
  id: number
  playerId: PlayerId
  emoji: ReactionEmoji
  /** Host clock, ms since epoch. */
  sentAt: number
}

/**
 * Everyone's dubs played together. It plays once the lead-in is over: by
 * then every player has had every take for a while, as takes are passed on
 * while dubbing. A take that's late joins in from wherever the scene is.
 */
export interface RevealState {
  playback: SharedPlayback
  /** The latest reactions, oldest first. Only the last few are kept. */
  reactions: Reaction[]
}

/** While players record their lines. The deadline is the phase's `endsAt`. */
export interface DubbingRound {
  /** Cast players who have said they're done. They can go back to their lines until the round ends. */
  done: PlayerId[]
  /**
   * Solo: dubbing is over and "That's a wrap!" is showing until this host
   * time, when the reveal begins. The phase's own deadline is left as it was.
   */
  wrapEndsAt?: number
}

/** A round that has been played, kept until the game ends. */
export interface RoundRecord {
  scene: SelectedScene
  cast: RoleCasting[]
  spectators: PlayerId[]
  /** The take kept for each clip, by clip id. */
  dubs: Record<string, DubRef>
  /** Votes each candidate got, by player id. Every candidate is listed. */
  votes: Record<PlayerId, number>
  /** Points each candidate earned this round, by player id. */
  points: Record<PlayerId, number>
}

/** After the last round. */
export interface FinalResults {
  trophies: Trophy[]
  /** Players ready to go back to the lobby. Once every connected player is, everyone goes. */
  ready: PlayerId[]
}

export interface GameSettings {
  mode: GameMode
  /** One per round, in the order they're played. The host must pick at least one. */
  scenes: SelectedScene[]
  roleAssignment: "vote" | "random"
  /**
   * How long the role vote, voting and results last. The lobby no longer
   * offers it (players didn't know what it meant), so it stays at its
   * default, but the game still follows it should it come back.
   */
  pace: PaceLevel
  /**
   * The lobby offers Timed ("normal") or Untimed ("unlimited"): no deadline,
   * so dubbing lasts until every dubber presses Finish. Solo defaults to
   * Untimed; group modes default to Timed.
   */
  dubbingTime: DubbingTime
}

/** The most scenes, and so rounds, a game can have. */
export const MAX_SCENES = 5

export interface ChatMessage {
  /** Monotonically increasing, assigned by the host. */
  id: number
  /** Player id of the sender, assigned by the host (never trusted from the client). */
  senderId: string
  /** Copied in when sent, so the name survives the sender leaving. */
  senderName: string
  text: string
  /** Host clock, ms since epoch. */
  sentAt: number
}

export interface GameState {
  phase: Phase
  phaseTiming: PhaseTiming
  players: Player[]
  settings: GameSettings
  chat: ChatMessage[]
  /** In the lobby: players' votes for scenes they'd like to play, by scene hash (scene-votes.ts). Cleared when a game starts. */
  sceneVotes: Record<string, PlayerId[]>

  // --- The game, across rounds. Empty in the lobby. ---
  /** The round in progress, as an index into settings.scenes. 0 in the lobby. */
  roundIndex: number
  /** Points so far, by player id. */
  scores: Record<PlayerId, number>
  /** How many rounds each player has spectated, by player id, for fair rotation. */
  sitOuts: Record<PlayerId, number>
  /** Rounds played so far, in order, from round-results on. */
  rounds: RoundRecord[]

  // --- The round in progress. ---
  /** Only while watching the original. */
  watch: WatchAlong | null
  /** Only while voting for roles. */
  roleVote: RoleVote | null
  /** Set once roles are decided, one entry per dubbable role. */
  cast: RoleCasting[]
  /** Players sitting this round out, set with the cast. */
  spectators: PlayerId[]
  /** Only while dubbing. */
  dubbing: DubbingRound | null
  /** The latest take of each clip the host has, by clip id. */
  dubs: Record<string, DubRef>
  /** Only during the reveal. */
  reveal: RevealState | null
  /** Only while voting for the best player. */
  vote: RoundVote | null
  /** Only on the final results. */
  final: FinalResults | null
}

export const LOBBY_TIMING: PhaseTiming = { enteredAt: 0, startsAt: 0, endsAt: null }

/** Everything about a game in progress, cleared. Used for the lobby. */
export function emptyGame(): Pick<
  GameState,
  "roundIndex" | "scores" | "sitOuts" | "rounds" | "watch" | "roleVote" | "cast" | "spectators" | "dubbing" | "dubs" | "reveal" | "vote" | "final"
> {
  return {
    roundIndex: 0,
    scores: {},
    sitOuts: {},
    rounds: [],
    watch: null,
    roleVote: null,
    cast: [],
    spectators: [],
    dubbing: null,
    dubs: {},
    reveal: null,
    vote: null,
    final: null,
  }
}

/** A new room's settings. */
export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  mode: "solo",
  scenes: [],
  roleAssignment: "vote",
  pace: "normal",
  dubbingTime: defaultDubbingTime("solo"),
}

export function createInitialState(): GameState {
  return {
    phase: "lobby",
    phaseTiming: LOBBY_TIMING,
    players: [],
    settings: { ...DEFAULT_SETTINGS, scenes: [] },
    chat: [],
    sceneVotes: {},
    ...emptyGame(),
  }
}

/** A player's copy of one scene. */
export function sceneStatusOf(player: Player, sceneHash: string): SceneStatus {
  return player.scenes[sceneHash] ?? { state: "waiting" }
}

/** Whether a player has every chosen scene. */
export function hasAllScenes(player: Player, settings: GameSettings): boolean {
  return settings.scenes.every((s) => sceneStatusOf(player, s.sceneHash).state === "ready")
}

/** How a player's scene downloads are going, for the lobby. */
export interface SceneDownloads {
  ready: number
  total: number
  /** Whether any download failed. */
  failed: boolean
  /** Overall, 0 to 100: ready scenes count 100, downloading ones their percent. */
  percent: number
}

export function sceneDownloads(player: Player, settings: GameSettings): SceneDownloads {
  const statuses = settings.scenes.map((s) => sceneStatusOf(player, s.sceneHash))
  const total = statuses.length
  const sum = statuses.reduce((n, s) => n + (s.state === "ready" ? 100 : s.state === "downloading" ? s.percent : 0), 0)
  return {
    ready: statuses.filter((s) => s.state === "ready").length,
    total,
    failed: statuses.some((s) => s.state === "failed"),
    percent: total ? Math.round(sum / total) : 100,
  }
}

/** Why the game can't start yet, or null if it can. */
export type StartBlocker = "no-scenes" | "few-players" | "many-players" | "downloading"

export function startBlocker(state: GameState): StartBlocker | null {
  const { mode, scenes } = state.settings
  const { minPlayers, maxPlayers } = MODES[mode]
  if (scenes.length === 0) return "no-scenes"
  if (state.players.length < minPlayers) return "few-players"
  if (state.players.length > maxPlayers) return "many-players"
  if (!state.players.every((p) => hasAllScenes(p, state.settings))) return "downloading"
  return null
}

/** The game can start once there's a scene, the player count suits the mode, and every player has every scene. */
export function canStartGame(state: GameState): boolean {
  return state.phase === "lobby" && startBlocker(state) === null
}

/** What the game needs to know about a scene, from its manifest alone. */
export function describeSelectedScene(sceneHash: string, manifest: SceneManifest, origin?: SceneOrigin): SelectedScene {
  const clips = sortClips(manifest.clips)
  const roles = manifest.roles
    .map((role) => ({ id: role.id, name: role.name, clipIds: clips.filter((c) => c.roleId === role.id).map((c) => c.id) }))
    .filter((role) => role.clipIds.length > 0)
  const dubbable = new Set(roles.flatMap((r) => r.clipIds))
  const lineMs = Object.fromEntries(clips.filter((c) => dubbable.has(c.id)).map((c) => [c.id, c.endMs - c.startMs]))
  const scene: SelectedScene = { sceneHash, title: manifest.title, durationMs: manifest.media.original.durationMs, roles, lineMs }
  if (origin) scene.origin = origin
  return scene
}

/** The scene of the round in progress. Null in the lobby. */
export function currentScene(state: GameState): SelectedScene | null {
  return state.phase === "lobby" ? null : (state.settings.scenes[state.roundIndex] ?? null)
}

/** Whether the round in progress is the game's last. */
export function isLastRound(state: GameState): boolean {
  return state.roundIndex >= state.settings.scenes.length - 1
}

/** Players who haven't locked in their roles, while a role vote is open. */
export function playersYetToVote(state: GameState): Player[] {
  const vote = state.roleVote
  return vote && !vote.closed ? state.players.filter((p) => p.connected && !vote.ballots[p.id]?.done) : []
}

/** The roles a player voices this round, in scene order. Empty for a spectator. */
export function rolesOf(state: GameState, playerId: string): DubbableRole[] {
  const roles = currentScene(state)?.roles ?? []
  return roles.filter((role) => state.cast.some((c) => c.roleId === role.id && c.playerId === playerId))
}

/** Whether a player is dubbing this round. */
export function isDubber(state: GameState, playerId: string): boolean {
  return state.cast.some((c) => c.playerId === playerId)
}

/**
 * The lines a player dubs: every clip of every role cast to them, in scene
 * order. Empty for a spectator. Clips come from the scene's manifest, which
 * every player has.
 */
export function linesOf(clips: readonly SceneClip[], cast: readonly RoleCasting[], playerId: string): SceneClip[] {
  const ownRoles = new Set(cast.filter((c) => c.playerId === playerId).map((c) => c.roleId))
  return sortClips(clips.filter((clip) => ownRoles.has(clip.roleId)))
}

/** The role a clip belongs to, among the round's dubbable roles. */
export function roleOfClip(state: GameState, clipId: string): DubbableRole | undefined {
  return currentScene(state)?.roles.find((role) => role.clipIds.includes(clipId))
}

/** Every clip a player dubs this round, by id, in scene order within each role. */
export function clipIdsOf(state: GameState, playerId: string): string[] {
  return rolesOf(state, playerId).flatMap((role) => role.clipIds)
}

/** How a cast player is getting on with their lines, for the waiting room. */
export interface DubbingProgress {
  player: Player
  /** Their lines the host has a take of. */
  sent: number
  lines: number
  done: boolean
}

/** Progress of every player still in the game with lines to dub, in player order. */
export function dubbingProgress(state: GameState): DubbingProgress[] {
  const done = new Set(state.dubbing?.done ?? [])
  return state.players.flatMap((player) => {
    const clipIds = clipIdsOf(state, player.id)
    if (clipIds.length === 0) return []
    const sent = clipIds.filter((id) => state.dubs[id]?.playerId === player.id).length
    return [{ player, sent, lines: clipIds.length, done: done.has(player.id) }]
  })
}

/** A round's dub, for playing or downloading: its scene, who voiced what, and the takes. */
export interface PlayedRound {
  scene: SelectedScene
  cast: RoleCasting[]
  dubs: Record<string, DubRef>
}

/** Every round with takes so far: the finished ones, then the one in progress (from dubbing on). */
export function playedRounds(state: GameState): PlayedRound[] {
  const done: PlayedRound[] = state.rounds.map(({ scene, cast, dubs }) => ({ scene, cast, dubs }))
  const scene = currentScene(state)
  const inProgress = scene && state.rounds.length === state.roundIndex && state.cast.length > 0
  return inProgress ? [...done, { scene, cast: state.cast, dubs: state.dubs }] : done
}

/** Every take named anywhere in the game, by `<round>:<clip id>`, for fetching and keeping them. */
export function allDubs(state: GameState): Record<string, DubRef> {
  const out: Record<string, DubRef> = {}
  playedRounds(state).forEach((round, i) => {
    for (const [clipId, dub] of Object.entries(round.dubs)) out[`${i}:${clipId}`] = dub
  })
  return out
}
