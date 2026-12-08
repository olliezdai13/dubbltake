/**
 * Intents and actions.
 *
 * - An Intent is what a client sends the host: unverified, "I'd like to do
 *   this". The host may reject it.
 * - An Action is the host's resolved, authoritative version of what
 *   happened, with sender ids, timestamps and any randomness already baked
 *   in, so the reducer stays pure and deterministic.
 *
 * Both carry the same `type` for the same underlying operation. Every action
 * that enters a phase carries the phase's timing (phases.ts).
 */

import type {
  ChatMessage,
  DubRef,
  GameSettings,
  PhaseTiming,
  Player,
  Reaction,
  RoleBallot,
  RoleCasting,
  RoundRecord,
  SceneStatus,
  SharedPlayback,
} from "./game-state.js"
import type { AvatarSpec } from "./avatar.js"
import type { Trophy } from "./trophies.js"
import type { VoteCandidate } from "./voting.js"

// --- Intents (client to host) ---

/**
 * Joining, or re-joining as the same player. The client makes up its own
 * player id and secret key, and keeps them to re-join with. If the host
 * already has a player with this id, `key` must hash to their `keyHash`.
 * A returning player can come back under a new name and avatar.
 */
export interface JoinLobbyIntent {
  type: "JOIN_LOBBY"
  name: string
  /** Six part ids. The host sanitizes it field by field (sanitizeAvatar). */
  avatar: unknown
  playerId: string
  key: string
  /** Hash of `key` (see hashRejoinKey), stored for a new player. */
  keyHash: string
}

/** Host only, in the lobby. `scenes` replaces the whole list, so adding, removing and reordering are all the same. */
export interface UpdateSettingsIntent {
  type: "UPDATE_SETTINGS"
  settings: Partial<GameSettings>
}

/**
 * A client's progress fetching one chosen scene. Names the scene hash, so a
 * report for a scene the host has since removed is ignored.
 */
export interface ReportSceneStatusIntent {
  type: "REPORT_SCENE_STATUS"
  sceneHash: string
  status: SceneStatus
}

/** A player (not the host) votes for a scene they'd like to play, or takes the vote back. Lobby only (scene-votes.ts). */
export interface VoteSceneIntent {
  type: "VOTE_SCENE"
  sceneHash: string
  vote: boolean
}

/** Host only. Starts the first round. */
export interface StartGameIntent {
  type: "START_GAME"
}

/**
 * While watching the original: the sender wants to skip the rest of it
 * (true), or has changed their mind (false). Once every connected player
 * wants to skip, role selection starts.
 */
export interface VoteSkipWatchIntent {
  type: "VOTE_SKIP_WATCH"
  skip: boolean
}

/**
 * While voting for roles: the player's whole ballot as it now stands, sent
 * on every tick so the tally is live. Replaces their earlier ballot, if any.
 */
export interface CastVoteIntent {
  type: "CAST_VOTE"
  ballot: RoleBallot
}

/**
 * A take of one of the sender's lines, while dubbing. The host fetches the
 * file by its hash over the files channel and checks it before accepting.
 * The latest take of a clip replaces the one before.
 */
export interface SubmitTakeIntent {
  type: "SUBMIT_TAKE"
  clipId: string
  sha256: string
  bytes: number
  sceneStartMs: number
  takeCount: number
  complete: boolean
}

/** While dubbing: "I've finished my lines" (the waiting room). Final: there's no going back. Only for cast players. */
export interface SetDoneDubbingIntent {
  type: "SET_DONE_DUBBING"
}

/** During the reveal. */
export interface SendReactionIntent {
  type: "SEND_REACTION"
  emoji: string
}

/**
 * While voting for the best player: a candidate's id. Replaces the player's
 * earlier ballot, if any. There's no skip: a player who hasn't voted when
 * time runs out is counted as skipping.
 */
export interface CastRoundVoteIntent {
  type: "CAST_ROUND_VOTE"
  candidateId: string
}

/** On the final results: whether this player is ready to go back to the lobby. */
export interface SetReadyIntent {
  type: "SET_READY"
  ready: boolean
}

/** Host only, any time during a game: everyone back to the lobby now. */
export interface ReturnToLobbyIntent {
  type: "RETURN_TO_LOBBY"
}

export interface SendChatIntent {
  type: "SEND_CHAT"
  text: string
}

/**
 * Leaving on purpose (the Leave button), unlike a dropped connection: the
 * player is removed for good and nothing waits for them.
 */
export interface LeaveRoomIntent {
  type: "LEAVE_ROOM"
}

export type Intent =
  | JoinLobbyIntent
  | UpdateSettingsIntent
  | ReportSceneStatusIntent
  | VoteSceneIntent
  | StartGameIntent
  | VoteSkipWatchIntent
  | CastVoteIntent
  | SubmitTakeIntent
  | SetDoneDubbingIntent
  | SendReactionIntent
  | CastRoundVoteIntent
  | SetReadyIntent
  | ReturnToLobbyIntent
  | SendChatIntent
  | LeaveRoomIntent

// --- Actions (host-resolved, fed to the reducer) ---

export interface JoinLobbyAction {
  type: "JOIN_LOBBY"
  player: Player
}

/** Not an intent: the host creates it when a dropped player joins again. */
export interface PlayerRejoinedAction {
  type: "PLAYER_REJOINED"
  playerId: string
  /** The name and avatar they came back with. */
  name: string
  avatar: AvatarSpec
}

/** A player who left on purpose. */
export interface LeaveRoomAction {
  type: "LEAVE_ROOM"
  playerId: string
}

/** Not an intent: the host creates it when a peer's connection drops. */
export interface PlayerLeftAction {
  type: "PLAYER_LEFT"
  playerId: string
}

export interface SendChatAction {
  type: "SEND_CHAT"
  message: ChatMessage
}

/** Only the settings that change, already validated. */
export interface UpdateSettingsAction {
  type: "UPDATE_SETTINGS"
  settings: Partial<GameSettings>
}

export interface ReportSceneStatusAction {
  type: "REPORT_SCENE_STATUS"
  playerId: string
  sceneHash: string
  status: SceneStatus
}

export interface VoteSceneAction {
  type: "VOTE_SCENE"
  playerId: string
  sceneHash: string
  vote: boolean
}

/**
 * A round starts: everyone watches its scene with the original voices.
 * Round 0 starts a new game, from the lobby; later rounds follow the round
 * results. The watch-along's playback is the phase's timing.
 */
export interface StartWatchingAction {
  type: "START_WATCHING"
  roundIndex: number
  timing: PhaseTiming & { endsAt: number }
}

export interface VoteSkipWatchAction {
  type: "VOTE_SKIP_WATCH"
  playerId: string
  skip: boolean
}

/** On to role selection: a vote, or (with random assignment) CAST_ROLES straight after. */
export interface StartRoleSelectionAction {
  type: "START_ROLE_SELECTION"
  timing: PhaseTiming
  /** True to open a role vote. */
  vote: boolean
}

/**
 * The role vote has ended: it stays on screen, closed, while everyone sees
 * the cast (sent just before, as CAST_ROLES), until the new timing's endsAt.
 */
export interface CloseRoleVoteAction {
  type: "CLOSE_ROLE_VOTE"
  timing: PhaseTiming
}

export interface CastVoteAction {
  type: "CAST_VOTE"
  playerId: string
  ballot: RoleBallot
}

/** Who voices what this round, already drawn: when random role selection starts, or when the role vote ends. */
export interface CastRolesAction {
  type: "CAST_ROLES"
  cast: RoleCasting[]
  spectators: string[]
}

/** The deadline is the timing's `endsAt`, already worked out. */
export interface StartDubbingAction {
  type: "START_DUBBING"
  timing: PhaseTiming
}

/** Solo: dubbing is over; "That's a wrap!" shows until `endsAt`, then the reveal. */
export interface WrapDubbingAction {
  type: "WRAP_DUBBING"
  endsAt: number
}

export interface SetDoneDubbingAction {
  type: "SET_DONE_DUBBING"
  playerId: string
}

/** Not an intent: the host creates it once it has a take's file and has checked it. */
export interface TakeReceivedAction {
  type: "TAKE_RECEIVED"
  clipId: string
  dub: DubRef
}

/** The dub plays for everyone when the lead-in is over. */
export interface StartRevealAction {
  type: "START_REVEAL"
  timing: PhaseTiming
  playback: SharedPlayback
}

export interface SendReactionAction {
  type: "SEND_REACTION"
  reaction: Reaction
}

/** The candidates are fixed now, names included. */
export interface StartVotingAction {
  type: "START_VOTING"
  timing: PhaseTiming
  candidates: VoteCandidate[]
}

export interface CastRoundVoteAction {
  type: "CAST_ROUND_VOTE"
  playerId: string
  candidateId: string | null
}

/** The round is counted: its record is kept, and its points added to the totals. */
export interface ShowRoundResultsAction {
  type: "SHOW_ROUND_RESULTS"
  timing: PhaseTiming
  record: RoundRecord
}

/** Solo, which has no round results: the round's record is kept, for downloads. No points. */
export interface RecordRoundAction {
  type: "RECORD_ROUND"
  record: RoundRecord
}

/** After the last round. The trophies are already worked out. */
export interface ShowFinalResultsAction {
  type: "SHOW_FINAL_RESULTS"
  timing: PhaseTiming
  trophies: Trophy[]
}

export interface SetReadyAction {
  type: "SET_READY"
  playerId: string
  ready: boolean
}

/** The game is over (it ended, or the host stopped it): back to the lobby, keeping the scenes and settings. */
export interface ReturnToLobbyAction {
  type: "RETURN_TO_LOBBY"
}

export type Action =
  | JoinLobbyAction
  | PlayerRejoinedAction
  | LeaveRoomAction
  | PlayerLeftAction
  | SendChatAction
  | UpdateSettingsAction
  | ReportSceneStatusAction
  | VoteSceneAction
  | StartWatchingAction
  | VoteSkipWatchAction
  | StartRoleSelectionAction
  | CastVoteAction
  | CloseRoleVoteAction
  | CastRolesAction
  | StartDubbingAction
  | SetDoneDubbingAction
  | WrapDubbingAction
  | TakeReceivedAction
  | StartRevealAction
  | SendReactionAction
  | StartVotingAction
  | CastRoundVoteAction
  | ShowRoundResultsAction
  | RecordRoundAction
  | ShowFinalResultsAction
  | SetReadyAction
  | ReturnToLobbyAction
