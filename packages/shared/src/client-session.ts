/**
 * Client-side mirror of the host's state. Starts from the host's snapshot,
 * then applies each numbered action with the same reducer the host uses.
 * If an action's number skips ahead, one was missed, so it asks the host
 * for a fresh snapshot instead of drifting out of sync.
 *
 * It also estimates the host's clock from the time stamped on each
 * message, so countdowns to host-clock deadlines match the host's. The
 * estimate ignores network delay, which is milliseconds on a direct
 * connection.
 */

import type { Intent } from "./actions.js"
import type { ClientTransport } from "./client-transport.js"
import type { GameState } from "./game-state.js"
import type { JoinRejectedMessage, JoinedMessage, PeerMessage } from "./messages.js"
import { reduce } from "./reducer.js"

export class ClientSession {
  private state: GameState | null = null
  /** Number of the last action applied. */
  private seq = 0
  private awaitingResync = false
  /** Host clock minus ours, from the latest message. */
  private hostClockOffset = 0
  private readonly listeners = new Set<(state: GameState) => void>()
  private joinHandler: ((outcome: JoinedMessage | JoinRejectedMessage) => void) | null = null
  private roomClosed = false
  private readonly transport: ClientTransport
  private readonly now: () => number

  constructor(transport: ClientTransport, now: () => number = Date.now) {
    this.transport = transport
    this.now = now
    transport.onMessage((message) => this.receive(message))
  }

  /** Null until the host's first snapshot arrives. */
  getState(): GameState | null {
    return this.state
  }

  /** Subscribes to state changes. Returns an unsubscribe function. */
  subscribe(listener: (state: GameState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Whether the host has said it's closing the room. */
  isRoomClosed(): boolean {
    return this.roomClosed
  }

  /** Called with the host's answer to JOIN_LOBBY. Overwrites any previous handler. */
  onJoin(handler: (outcome: JoinedMessage | JoinRejectedMessage) => void): void {
    this.joinHandler = handler
  }

  /** The host's clock right now, as best we can tell. */
  hostNow(): number {
    return this.now() + this.hostClockOffset
  }

  submit(intent: Intent): void {
    this.transport.send({ type: "INTENT", intent })
  }

  private receive(message: PeerMessage): void {
    if (message.type === "JOINED" || message.type === "JOIN_REJECTED") return this.joinHandler?.(message)
    if (message.type === "ROOM_CLOSED") {
      this.roomClosed = true
      for (const listener of this.listeners) if (this.state) listener(this.state)
      return
    }
    if (message.type === "STATE" || message.type === "ACTION") this.hostClockOffset = message.hostTime - this.now()
    if (message.type === "STATE") {
      this.awaitingResync = false
      this.apply(message.state, message.seq)
    }
    if (message.type === "ACTION") {
      // Ignore actions until we have a snapshot, or while waiting for one.
      if (!this.state || this.awaitingResync) return
      // Already have this one.
      if (message.seq <= this.seq) return
      if (message.seq !== this.seq + 1) {
        this.awaitingResync = true
        this.transport.send({ type: "RESYNC_REQUEST" })
        return
      }
      this.apply(reduce(this.state, message.action), message.seq)
    }
  }

  private apply(state: GameState, seq: number): void {
    this.state = state
    this.seq = seq
    for (const listener of this.listeners) listener(state)
  }
}
