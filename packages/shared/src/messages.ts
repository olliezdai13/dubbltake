/**
 * Envelope for everything sent over the P2P data channel.
 *
 * The host sends a full STATE snapshot only when a client joins or asks to
 * resync. Every change after that is a small ACTION, numbered so a client
 * can tell if it missed one.
 *
 * Both carry the host's clock when sent, so clients can count down to
 * host-clock deadlines (like a vote's end) even if their own clock is off.
 */

import type { Action, Intent } from "./actions.js"
import type { GameState } from "./game-state.js"
import type { LibraryMessage } from "./library-share.js"

/** Host to client: the full state, as of action number `seq`. */
export interface StateMessage {
  type: "STATE"
  state: GameState
  seq: number
  /** Host clock, ms since epoch. */
  hostTime: number
}

/** Host to client: one change. `seq` goes up by exactly 1 each time. */
export interface ActionMessage {
  type: "ACTION"
  action: Action
  seq: number
  /** Host clock, ms since epoch. */
  hostTime: number
}

/** Host to client: your JOIN_LOBBY worked, and this is who you are. */
export interface JoinedMessage {
  type: "JOINED"
  playerId: string
}

/**
 * Host to client: your JOIN_LOBBY didn't work.
 * - `in-progress`: the game has started, and only its players can re-join.
 * - `not-recognized`: that player id is taken and the key didn't match.
 * - `invalid`: the request was malformed.
 */
export interface JoinRejectedMessage {
  type: "JOIN_REJECTED"
  reason: "in-progress" | "not-recognized" | "invalid"
}

/** Client to host: "I'd like to do this." */
export interface IntentMessage {
  type: "INTENT"
  intent: Intent
}

/** Client to host: "I missed an action, send me a full snapshot." */
export interface ResyncRequestMessage {
  type: "RESYNC_REQUEST"
}

/** Host to everyone, just before it closes the room on purpose, so players know the game is over rather than their own connection dropping. */
export interface RoomClosedMessage {
  type: "ROOM_CLOSED"
}

export type PeerMessage =
  | StateMessage
  | ActionMessage
  | JoinedMessage
  | JoinRejectedMessage
  | IntentMessage
  | ResyncRequestMessage
  | RoomClosedMessage
  /** The scene library's side channel (library-share.ts): never seen by the game's sessions. */
  | LibraryMessage
