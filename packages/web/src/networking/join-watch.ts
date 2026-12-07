/**
 * Makes sure a join attempt always ends. PeerJS stays silent in some of
 * the ways a join can go wrong, so without a deadline the player would
 * wait forever:
 *
 * - The signaling broker doesn't answer: PeerJS's id request and its
 *   WebSocket have no timeout of their own.
 * - The room's host is still registered with the broker but gone (its
 *   network dropped, its laptop slept, its tab is frozen): the broker
 *   hands our offer to a socket nobody reads, and nothing ever answers.
 * - The host answers but no direct route works (STUN only, no TURN):
 *   ICE reports "failed" eventually, but that can take a long while.
 *
 * Kept apart from PeerJS, so it can be tested with fake timers. The
 * transport reports how far the join got; this decides when it has
 * failed, and why, as best the stage it reached can tell.
 */

/** Why a join failed, as far as we can tell. */
export type JoinFailure =
  /** The broker says no peer has that id. */
  | "no-room"
  /** The broker took our offer but the host never answered, or answered and then fell silent. */
  | "no-answer"
  /** The host answered but no direct connection could be made. */
  | "no-route"
  /** Couldn't reach, or lost, the signaling broker. */
  | "no-broker"

/** How long a whole join may take, broker to the host's welcome, before we give up. */
export const JOIN_TIMEOUT_MS = 15_000

/** How far a join got: the broker is open, the host has answered, the data channel is open. */
type Stage = "broker" | "offered" | "answered" | "connected"
const STAGES: readonly Stage[] = ["broker", "offered", "answered", "connected"]

/** What a transport reports to a JoinWatch. Every call is ignored once the join has ended. */
export interface JoinProgress {
  /** Connected to the broker, and asked it to connect us to the host. */
  brokerOpened(): void
  /** The host answered our offer (ICE started checking). */
  hostAnswered(): void
  /** The data channel to the host is open; we're waiting for the host to accept us. */
  channelOpened(): void
  /** PeerJS reported an error on the Peer itself, with its `type`. */
  peerError(type: string): void
  /** The connection to the host failed or closed before the join finished. */
  connectionLost(): void
}

/** PeerJS's Peer error types that mean the broker, not the room, is the problem. */
const BROKER_ERRORS = new Set(["network", "server-error", "socket-error", "socket-closed", "disconnected", "invalid-key", "ssl-unavailable"])

export class JoinWatch implements JoinProgress {
  private stage: Stage = "broker"
  private ended = false
  private readonly timer: ReturnType<typeof setTimeout>
  private readonly onFail: (failure: JoinFailure) => void

  /** @param onFail called at most once, if the join fails or runs out of time. */
  constructor(onFail: (failure: JoinFailure) => void, timeoutMs = JOIN_TIMEOUT_MS) {
    this.onFail = onFail
    this.timer = setTimeout(() => this.fail(this.stageFailure()), timeoutMs)
  }

  brokerOpened(): void {
    this.advance("offered")
  }

  hostAnswered(): void {
    this.advance("answered")
  }

  channelOpened(): void {
    this.advance("connected")
  }

  peerError(type: string): void {
    if (type === "peer-unavailable") return this.fail("no-room")
    if (BROKER_ERRORS.has(type) && this.stage === "broker") return this.fail("no-broker")
    // Once we've reached the host, losing the broker doesn't matter: the connection is direct.
    if (BROKER_ERRORS.has(type)) return
    this.fail(this.stageFailure())
  }

  connectionLost(): void {
    this.fail(this.stageFailure())
  }

  /** The host accepted or turned us down: the join has ended either way. */
  succeeded(): void {
    this.stop()
  }

  /** Stops watching, e.g. when the player gives up on the join. */
  stop(): void {
    this.ended = true
    clearTimeout(this.timer)
  }

  /** What a failure at the current stage most likely means. */
  private stageFailure(): JoinFailure {
    switch (this.stage) {
      case "broker":
        return "no-broker"
      case "offered":
        return "no-answer"
      case "answered":
        return "no-route"
      case "connected":
        return "no-answer"
    }
  }

  private advance(stage: Stage): void {
    if (!this.ended && STAGES.indexOf(stage) > STAGES.indexOf(this.stage)) this.stage = stage
  }

  private fail(failure: JoinFailure): void {
    if (this.ended) return
    this.stop()
    this.onFail(failure)
  }
}
