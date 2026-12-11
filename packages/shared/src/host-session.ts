/**
 * Host-side game loop: receives intents through a HostTransport, resolves them
 * into numbered Actions, runs them through the reducer, and broadcasts each
 * action. Environment-agnostic, so it runs the same over PeerJS in a browser, a
 * future server transport, or FakeHostTransport in tests.
 *
 * The game moves through its phases by the phase machine (phases.ts): the host
 * keeps one timer, for the phase in progress, and moves on when it fires or as
 * soon as every connected player is done with the phase.
 *
 * Players and connections are separate: a player keeps their id when they drop
 * and re-join on a new connection.
 *
 * The host player is a peer like any other: they join over their own connection
 * (in the browser, a LocalPeerTransport), and the first join on `hostPeerId`
 * makes them the host. Host-only intents are checked against `isHost` in the
 * state, never a fixed id.
 */

import type { Action, Intent, JoinLobbyIntent } from "./actions.js"
import { sameAvatar, sanitizeAvatar } from "./avatar.js"
import {
  allDubs,
  canStartGame,
  createInitialState,
  currentScene,
  REACTION_EMOJIS,
  roleOfClip,
  type DubRef,
  type GameState,
  type Phase,
  type Player,
  type PlayerId,
  type ReactionEmoji,
} from "./game-state.js"
import type { HostTransport, PeerId } from "./host-transport.js"
import {
  cleanBallot,
  cleanSceneStatus,
  cleanSettings,
  cleanTake,
  cleanText,
  isToken,
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
  sameBallot,
  sameSceneStatus,
} from "./intent-validation.js"
import type { JoinRejectedMessage } from "./messages.js"
import { modeFitsPlayers } from "./modes.js"
import { enterPhase, nextPhase, phaseDone, phaseTimerAt, wrapUpPhase } from "./phases.js"
import { reduce, sceneStatuses } from "./reducer.js"
import { canVoteScene } from "./scene-votes.js"
import { sha256Hex } from "./scene-package.js"
import { defaultScheduler, type Scheduler } from "./scheduler.js"
import { canVoteFor } from "./voting.js"

/** A player's reactions closer together than this are dropped, so nobody can flood everyone else. */
export const MIN_REACTION_GAP_MS = 250

/** The hash of a rejoin key stored as a player's `keyHash`. Keys are ASCII (see isToken). */
export function hashRejoinKey(key: string): Promise<string> {
  return sha256Hex(Uint8Array.from(key, (c) => c.charCodeAt(0)))
}

export interface HostSessionOptions {
  now?: () => number
  random?: () => number
  schedule?: Scheduler
  hashKey?: (key: string) => Promise<string>
  /**
   * Fetches a file from a connected peer by its hash, at most maxBytes, for
   * their takes. In the browser this is the peer's FileTransfer. Without
   * one, remote takes are never accepted.
   */
  fetchFile?: (peerId: PeerId, sha256: string, maxBytes: number) => Promise<Uint8Array>
  hashFile?: (bytes: Uint8Array) => Promise<string>
}

export class HostSession {
  private state: GameState = createInitialState()
  /** Number of the last action applied. */
  private seq = 0
  private readonly listeners = new Set<(state: GameState) => void>()
  private readonly transport: HostTransport
  private readonly now: () => number
  private readonly random: () => number
  private readonly schedule: Scheduler
  private readonly hashKey: (key: string) => Promise<string>
  private readonly fetchFile: (peerId: PeerId, sha256: string, maxBytes: number) => Promise<Uint8Array>
  private readonly hashFile: (bytes: Uint8Array) => Promise<string>
  /**
   * The bytes of every take in the game, by sha256, kept until it's over: a
   * re-record drops the take it replaces, and the lobby or closing the room
   * drops them all. In memory only.
   */
  private readonly takeFiles = new Map<string, Uint8Array>()
  /** The take being fetched for each clip. A newer one makes an older fetch's result be ignored. */
  private readonly takesInFlight = new Map<string, string>()
  /** Bumped each round, so a fetch from an earlier round is ignored. */
  private round = 0
  /** The timer of the phase in progress, if it has one. */
  private cancelPhaseTimer: (() => void) | null = null
  /** Which player each connection is, once they've joined, and back. */
  private readonly playerByPeer = new Map<PeerId, PlayerId>()
  private readonly peerByPlayer = new Map<PlayerId, PeerId>()
  /** The connection the host player joins on. */
  private readonly hostPeerId: PeerId

  /**
   * @param hostPeerId the connection the host player joins on. Nobody else
   *   can join until they have. Clock, randomness, timers and key hashing
   *   can be replaced, for tests.
   */
  constructor(transport: HostTransport, hostPeerId: PeerId, options: HostSessionOptions = {}) {
    this.transport = transport
    this.hostPeerId = hostPeerId
    this.now = options.now ?? Date.now
    this.random = options.random ?? Math.random
    this.schedule = options.schedule ?? defaultScheduler
    this.hashKey = options.hashKey ?? hashRejoinKey
    this.fetchFile = options.fetchFile ?? (() => Promise.reject(new Error("No file channel")))
    this.hashFile = options.hashFile ?? sha256Hex

    transport.onPeerConnected((peerId) => this.sendSnapshot(peerId))
    transport.onPeerDisconnected((peerId) => {
      const playerId = this.playerByPeer.get(peerId)
      if (!playerId) return
      this.unlink(peerId)
      this.dispatch({ type: "PLAYER_LEFT", playerId })
      // Dropped players aren't waited for.
      this.endPhaseIfDone()
    })
    transport.onMessage((peerId, message) => {
      if (message.type === "RESYNC_REQUEST") return this.sendSnapshot(peerId)
      if (message.type !== "INTENT") return
      if (message.intent?.type === "JOIN_LOBBY") return this.joinRemote(peerId, message.intent)
      const playerId = this.playerByPeer.get(peerId)
      if (playerId) this.handleIntent(playerId, message.intent)
    })
  }

  getState(): GameState {
    return this.state
  }

  /** Subscribes to state changes. Returns an unsubscribe function. */
  subscribe(listener: (state: GameState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The player on a connection, if it has joined. */
  playerIdOf(peerId: PeerId): PlayerId | undefined {
    return this.playerByPeer.get(peerId)
  }

  /** The connection a player is on, while they're connected. */
  peerIdOf(playerId: PlayerId): PeerId | undefined {
    return this.peerByPlayer.get(playerId)
  }

  /** A take's file, if it's one the host holds for this game. For serving to players. */
  getTakeFile(sha256: string): Uint8Array | undefined {
    return this.takeFiles.get(sha256)
  }

  /** Stops any pending timer and drops the game's takes. Call when the session is thrown away. */
  close(): void {
    this.stopPhaseTimer()
    this.clearTakes()
  }

  private isHost(playerId: PlayerId): boolean {
    return this.findPlayer(playerId)?.isHost === true
  }

  private isConnected(playerId: PlayerId): boolean {
    return this.findPlayer(playerId)?.connected === true
  }

  /** Intents from a player who has joined. Joining itself is handled by joinRemote. */
  private handleIntent(senderId: PlayerId, intent: Intent): void {
    // Intents arrive unvalidated off the wire, so check shapes defensively.
    switch (intent?.type) {
      case "SEND_CHAT":
        return this.chat(senderId, intent.text)
      case "UPDATE_SETTINGS":
        return this.updateSettings(senderId, intent.settings)
      case "REPORT_SCENE_STATUS":
        return this.reportSceneStatus(senderId, intent.sceneHash, intent.status)
      case "VOTE_SCENE":
        if (canVoteScene(this.state, senderId, intent.sceneHash, intent.vote)) {
          this.dispatch({ type: "VOTE_SCENE", playerId: senderId, sceneHash: intent.sceneHash, vote: intent.vote })
        }
        return
      case "START_GAME":
        if (this.isHost(senderId) && canStartGame(this.state)) this.enter("watching")
        return
      case "VOTE_SKIP_WATCH":
        return this.voteSkipWatch(senderId, intent.skip)
      case "CAST_VOTE":
        return this.castVote(senderId, intent.ballot)
      case "SUBMIT_TAKE":
        return this.receiveTake(senderId, intent, (sha256, maxBytes) => {
          const peerId = this.peerByPlayer.get(senderId)
          return peerId ? this.fetchFile(peerId, sha256, maxBytes) : Promise.reject(new Error("Not connected"))
        })
      case "SET_DONE_DUBBING":
        return this.setDoneDubbing(senderId)
      case "SEND_REACTION":
        return this.react(senderId, intent.emoji)
      case "CAST_ROUND_VOTE":
        return this.castRoundVote(senderId, intent.candidateId)
      case "SET_READY":
        return this.setReady(senderId, intent.ready)
      case "RETURN_TO_LOBBY":
        if (this.isHost(senderId) && this.state.phase !== "lobby") this.enter("lobby")
        return
      case "LEAVE_ROOM":
        return this.leaveRoom(senderId)
      default:
        return
    }
  }

  // --- The phase machine ---

  /** Enters a phase: dispatches its actions, then times it, and moves on straight away if it's already done. */
  private enter(phase: Phase): void {
    this.stopPhaseTimer()
    if (phase === "watching" || phase === "lobby") this.round += 1
    if (phase === "lobby") this.clearTakes()
    for (const action of enterPhase(this.state, phase, this.now(), this.random)) this.dispatch(action)
    this.timePhase()
    this.endPhaseIfDone()
  }

  /** Sets the timer that ends the phase: at its deadline plus any grace, or when its wrap-up ends (phaseTimerAt). */
  private timePhase(): void {
    const timing = this.state.phaseTiming
    const at = phaseTimerAt(this.state)
    if (at === null) return
    const wrapEndsAt = this.state.dubbing?.wrapEndsAt
    this.cancelPhaseTimer = this.schedule(
      () => {
        // Only the phase and wrap-up it was set for.
        if (this.state.phaseTiming === timing && this.state.dubbing?.wrapEndsAt === wrapEndsAt) this.advance()
      },
      Math.max(0, at - this.now()),
    )
  }

  /** Ends the phase in progress: a wrap-up within it if it has one, otherwise on to the next phase. */
  private advance(): void {
    if (this.state.phase === "lobby") return
    const wrapUp = wrapUpPhase(this.state, this.now(), this.random)
    if (!wrapUp) return this.enter(nextPhase(this.state))
    this.stopPhaseTimer()
    for (const action of wrapUp) this.dispatch(action)
    this.timePhase()
  }

  /** Moves on early once every connected player is done with the phase in progress. */
  private endPhaseIfDone(): void {
    if (this.state.phase !== "lobby" && phaseDone(this.state)) this.advance()
  }

  private stopPhaseTimer(): void {
    this.cancelPhaseTimer?.()
    this.cancelPhaseTimer = null
  }

  // --- Joining and leaving ---

  /**
   * A connection joining as a new player, or re-joining as an existing one.
   * New players can only join in the lobby. A returning player must show
   * the key matching their keyHash; if they're somehow still connected on
   * an old connection (a duplicated tab, or a drop we haven't noticed),
   * the new connection takes over.
   */
  private joinRemote(peerId: PeerId, intent: JoinLobbyIntent): void {
    // One player per connection.
    if (this.playerByPeer.has(peerId)) return
    const { playerId, key, keyHash } = intent
    const name = cleanText(intent.name, MAX_NAME_LENGTH)
    if (!isToken(playerId) || !isToken(key) || !isToken(keyHash) || !name) return this.rejectJoin(peerId, "invalid")
    const avatar = sanitizeAvatar(intent.avatar)
    const asHost = peerId === this.hostPeerId
    // The host player is always the first in, so the room is theirs.
    if (!asHost && !this.state.players.some((p) => p.isHost)) return this.rejectJoin(peerId, "invalid")

    const existing = this.findPlayer(playerId)
    if (!existing) {
      if (this.state.phase !== "lobby") return this.rejectJoin(peerId, "in-progress")
      this.link(peerId, playerId)
      this.dispatch({
        type: "JOIN_LOBBY",
        player: {
          id: playerId,
          name,
          avatar,
          isHost: asHost,
          connected: true,
          // The host can't re-join (closing their tab closes the room), so they need no key.
          keyHash: asHost ? null : keyHash,
          scenes: sceneStatuses({ isHost: asHost, scenes: {} }, this.state.settings),
        },
      })
      this.transport.sendTo(peerId, { type: "JOINED", playerId })
      return
    }
    // Nobody else can take the host's seat.
    if (existing.isHost) return this.rejectJoin(peerId, "not-recognized")

    this.hashKey(key).then(
      (hash) => {
        // Things may have moved on while hashing.
        if (!this.transport.listPeers().includes(peerId) || this.playerByPeer.has(peerId)) return
        const player = this.findPlayer(playerId)
        // They left the lobby meanwhile, so they're new again.
        if (!player) return this.joinRemote(peerId, intent)
        if (hash !== player.keyHash) return this.rejectJoin(peerId, "not-recognized")
        this.rejoin(peerId, player, name, avatar)
      },
      () => this.rejectJoin(peerId, "invalid"),
    )
  }

  private leaveRoom(senderId: PlayerId): void {
    // The host closes the room instead.
    if (this.isHost(senderId)) return
    const peerId = this.peerByPlayer.get(senderId)
    if (peerId) {
      // Forget it first, so the disconnect doesn't also count as dropping.
      this.unlink(peerId)
      this.transport.disconnect(peerId)
    }
    this.dispatch({ type: "LEAVE_ROOM", playerId: senderId })
    // They might have been the last one the phase was waiting on.
    this.endPhaseIfDone()
  }

  private rejoin(peerId: PeerId, player: Player, name: string, avatar: Player["avatar"]): void {
    const oldPeer = this.peerByPlayer.get(player.id)
    if (oldPeer) {
      // Forget it first, so its disconnect doesn't count as the player leaving.
      this.unlink(oldPeer)
      this.transport.disconnect(oldPeer)
    }
    this.link(peerId, player.id)
    if (!player.connected || player.name !== name || !sameAvatar(player.avatar, avatar)) {
      this.dispatch({ type: "PLAYER_REJOINED", playerId: player.id, name, avatar })
    }
    this.transport.sendTo(peerId, { type: "JOINED", playerId: player.id })
  }

  private rejectJoin(peerId: PeerId, reason: JoinRejectedMessage["reason"]): void {
    this.transport.sendTo(peerId, { type: "JOIN_REJECTED", reason })
  }

  private link(peerId: PeerId, playerId: PlayerId): void {
    this.playerByPeer.set(peerId, playerId)
    this.peerByPlayer.set(playerId, peerId)
  }

  private unlink(peerId: PeerId): void {
    const playerId = this.playerByPeer.get(peerId)
    this.playerByPeer.delete(peerId)
    if (playerId !== undefined && this.peerByPlayer.get(playerId) === peerId) this.peerByPlayer.delete(playerId)
  }

  // --- The lobby ---

  private updateSettings(senderId: PlayerId, settings: unknown): void {
    if (!this.isHost(senderId) || this.state.phase !== "lobby") return
    const clean = cleanSettings(settings)
    if (!clean) return
    if (clean.mode !== undefined && !modeFitsPlayers(clean.mode, this.state.players.length)) return
    this.dispatch({ type: "UPDATE_SETTINGS", settings: clean })
  }

  private reportSceneStatus(senderId: PlayerId, sceneHash: unknown, status: unknown): void {
    // The host's own statuses are set by the reducer, never reported.
    const player = this.findPlayer(senderId)
    // Any phase: a player who re-joins mid-game fetches the scenes again, and the
    // state shouldn't claim they have them until they do.
    if (!player || player.isHost || typeof sceneHash !== "string") return
    // Late reports about a scene the host has since removed.
    if (!this.state.settings.scenes.some((s) => s.sceneHash === sceneHash)) return
    const clean = cleanSceneStatus(status)
    if (clean && !sameSceneStatus(player.scenes[sceneHash], clean)) {
      this.dispatch({ type: "REPORT_SCENE_STATUS", playerId: senderId, sceneHash, status: clean })
    }
  }

  // --- A round ---

  /** A player voting to skip the rest of the watch-along, or taking it back. */
  private voteSkipWatch(playerId: PlayerId, skip: unknown): void {
    const watch = this.state.watch
    if (this.state.phase !== "watching" || !watch || typeof skip !== "boolean") return
    if (!this.isConnected(playerId) || watch.skipVotes.includes(playerId) === skip) return
    this.dispatch({ type: "VOTE_SKIP_WATCH", playerId, skip })
    this.endPhaseIfDone()
  }

  private castVote(senderId: PlayerId, ballot: unknown): void {
    const vote = this.state.roleVote
    if (!this.isConnected(senderId) || this.state.phase !== "role-selection" || !vote || vote.closed) return
    const clean = cleanBallot(ballot, currentScene(this.state)?.roles.map((r) => r.id) ?? [])
    if (!clean) return
    const current = vote.ballots[senderId]
    if (current && sameBallot(current, clean)) return
    this.dispatch({ type: "CAST_VOTE", playerId: senderId, ballot: clean })
    this.endPhaseIfDone()
  }

  private setDoneDubbing(playerId: PlayerId): void {
    const dubbing = this.state.dubbing
    if (this.state.phase !== "dubbing" || !dubbing) return
    if (!this.state.cast.some((c) => c.playerId === playerId) || dubbing.done.includes(playerId)) return
    this.dispatch({ type: "SET_DONE_DUBBING", playerId })
    this.endPhaseIfDone()
  }

  /**
   * A take of one of the player's lines. Checks what it can straight away,
   * then fetches the file, checks it matches, and only then records it, in
   * place of any earlier take of that clip.
   */
  private receiveTake(
    playerId: PlayerId,
    raw: unknown,
    getBytes: (sha256: string, maxBytes: number) => Promise<Uint8Array>,
  ): void {
    const take = cleanTake(raw, currentScene(this.state)?.durationMs ?? 0)
    if (!take || this.state.phase !== "dubbing") return
    const role = roleOfClip(this.state, take.clipId)
    if (!role || !this.state.cast.some((c) => c.roleId === role.id && c.playerId === playerId)) return
    const { clipId, sha256 } = take
    // Already have it, or already fetching it (a resend).
    if (this.state.dubs[clipId]?.sha256 === sha256 || this.takesInFlight.get(clipId) === sha256) return

    this.takesInFlight.set(clipId, sha256)
    const round = this.round
    const current = () => this.round === round && this.takesInFlight.get(clipId) === sha256
    getBytes(sha256, take.bytes)
      .then(async (bytes) => {
        if (bytes.length !== take.bytes || (await this.hashFile(bytes)) !== sha256) throw new Error("Take doesn't match")
        if (!current() || this.state.phase !== "dubbing") return
        this.takesInFlight.delete(clipId)
        const replaced = this.state.dubs[clipId]?.sha256
        this.takeFiles.set(sha256, bytes)
        const dub: DubRef = { playerId, sha256, bytes: take.bytes, sceneStartMs: take.sceneStartMs, takeCount: take.takeCount, complete: take.complete }
        this.dispatch({ type: "TAKE_RECEIVED", clipId, dub })
        if (replaced && !Object.values(allDubs(this.state)).some((d) => d.sha256 === replaced)) this.takeFiles.delete(replaced)
      })
      .catch(() => {
        // The player resends if it doesn't show up in the state.
        if (current()) this.takesInFlight.delete(clipId)
      })
  }

  private react(playerId: PlayerId, emoji: unknown): void {
    const reveal = this.state.reveal
    if (this.state.phase !== "reveal" || !reveal || !REACTION_EMOJIS.includes(emoji as ReactionEmoji)) return
    const now = this.now()
    const last = reveal.reactions.filter((r) => r.playerId === playerId).at(-1)
    if (last && now - last.sentAt < MIN_REACTION_GAP_MS) return
    const id = (reveal.reactions.at(-1)?.id ?? 0) + 1
    this.dispatch({ type: "SEND_REACTION", reaction: { id, playerId, emoji: emoji as ReactionEmoji, sentAt: now } })
  }

  /**
   * A vote for someone else. Can be changed until the vote ends. There's no
   * skip intent: only running out of time skips, so a null is ignored.
   */
  private castRoundVote(playerId: PlayerId, candidateId: unknown): void {
    const vote = this.state.vote
    if (this.state.phase !== "voting" || !vote || !this.isConnected(playerId)) return
    const candidate = vote.candidates.find((c) => c.id === candidateId)
    if (!candidate || !canVoteFor(playerId, candidate)) return
    if (vote.ballots[playerId] === candidate.id) return
    this.dispatch({ type: "CAST_ROUND_VOTE", playerId, candidateId: candidate.id })
    this.endPhaseIfDone()
  }

  private setReady(playerId: PlayerId, ready: unknown): void {
    const final = this.state.final
    if (this.state.phase !== "final-results" || !final || typeof ready !== "boolean" || !this.isConnected(playerId)) return
    if (final.ready.includes(playerId) === ready) return
    this.dispatch({ type: "SET_READY", playerId, ready })
    this.endPhaseIfDone()
  }

  // --- Everything else ---

  private clearTakes(): void {
    this.takeFiles.clear()
    this.takesInFlight.clear()
  }

  private chat(senderId: PlayerId, text: unknown): void {
    // Only players who have joined can chat.
    const sender = this.findPlayer(senderId)
    const cleanMessage = cleanText(text, MAX_CHAT_LENGTH)
    if (!sender || !cleanMessage) return
    this.dispatch({
      type: "SEND_CHAT",
      message: {
        id: (this.state.chat.at(-1)?.id ?? 0) + 1,
        senderId,
        senderName: sender.name,
        text: cleanMessage,
        sentAt: this.now(),
      },
    })
  }

  private findPlayer(id: PlayerId): Player | undefined {
    return this.state.players.find((p) => p.id === id)
  }

  private sendSnapshot(peerId: PeerId): void {
    this.transport.sendTo(peerId, { type: "STATE", state: this.state, seq: this.seq, hostTime: this.now() })
  }

  private dispatch(action: Action): void {
    this.state = reduce(this.state, action)
    this.seq += 1
    for (const listener of this.listeners) listener(this.state)
    this.transport.broadcast({ type: "ACTION", action, seq: this.seq, hostTime: this.now() })
  }
}
