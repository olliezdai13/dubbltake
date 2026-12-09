/**
 * Which room this tab is in, and how it got there: hosting one (a
 * HostedRoom, whose host player plays through its own GameClient) or
 * joining one over PeerJS. Either way the UI plays through `client`, the
 * same kind of object on every machine; `room` is only there for what
 * belongs to running the room (its code, opening a scene, closing it).
 *
 * Joins as this tab's player for the room, so a dropped player comes back
 * as themselves (./player-identity.ts). No UI here: React subscribes to it.
 */

import {
  cleanLibraryMessage,
  libraryPort,
  GameClient,
  isLibraryMessage,
  PlayerLibraryShare,
  type RoomLibrary,
  SceneCache,
  tapClientTransport,
  type AvatarSpec,
  type JoinRejectedMessage,
  type SceneLibrary,
} from "@dubbltake/shared"
import { analytics } from "../analytics"
import { openLibrary, sceneQuality } from "../library/open-library"
import { starterPack } from "../starter/starter-pack"
import { HostedRoom } from "./hosted-room"
import { JoinWatch, type JoinFailure } from "./join-watch"
import { normalizeRoomCode } from "./peer-config"
import { PeerJsClientTransport, type ClientStatus } from "./peerjs-client-transport"
import { claimIdentity, forgetIdentity, forgetLastRoomCode, newIdentity, rememberIdentity } from "./player-identity"

const JOIN_REJECTIONS: Record<JoinRejectedMessage["reason"], string> = {
  "in-progress": "That room's game has already started. Only its players can re-join.",
  "not-recognized": "Couldn't re-join that room as you.",
  invalid: "Couldn't join that room.",
}

/** Why a join never reached the host, as best ./join-watch.ts can tell. */
const JOIN_FAILURES: Record<JoinFailure, string> = {
  "no-room": "There's no room with that code. Check the code and try again.",
  "no-answer": "That room isn't answering. It may have just closed. Check the code and try again.",
  "no-route":
    "Found the room, but couldn't connect directly to the host. A VPN or a strict network on either side can block this.",
  "no-broker": "Couldn't reach the connection server. Check your internet connection and try again.",
}

export interface ControllerView {
  /** The client this tab plays through, from the moment it starts joining or hosting. */
  client: GameClient | null
  /** Set while this tab runs the room. */
  room: HostedRoom | null
  /**
   * The room's code: the hosted room's once it's created (copied here so a
   * change to it is a change to the view), or the code joined with once the
   * host has accepted us.
   */
  roomCode: string | null
  /** The connection to the host. The host's own is always connected. */
  connection: ClientStatus | null
  error: string | null
  /** Everyone else's scenes in the room, and getting them. The host's and a player's alike. */
  libraryRoom: RoomLibrary | null
}

export class GameController {
  private view: ControllerView = { client: null, room: null, roomCode: null, connection: null, error: null, libraryRoom: null }
  private readonly listeners = new Set<() => void>()
  /** Kept across rooms, so re-joining with the same scene needs no download. */
  private readonly cache = new SceneCache()
  /** Bumped on every join, host and leave, so one that's still getting an identity knows it's stale. */
  private attempt = 0
  /** Releases this tab's hold on the identity it joined with. */
  private releaseIdentity: (() => void) | null = null
  /** The last room joined, to re-join after losing the connection. */
  private lastJoin: { roomCode: string; name: string; avatar: AvatarSpec } | null = null
  /** The room and player we're in, once the host has accepted us. */
  private joined: { roomCode: string; playerId: string } | null = null
  /** Ends the join in progress if it fails or takes too long. */
  private joinWatch: JoinWatch | null = null
  /** Library sharing with the room last joined. Kept across re-joins of that room, so getting scenes carries on. */
  private share: { roomCode: string; client: PlayerLibraryShare } | null = null

  /** Library sharing for a room: the one already going if it's the same room. */
  private shareFor(roomCode: string, library: SceneLibrary): PlayerLibraryShare {
    if (this.share?.roomCode === roomCode) return this.share.client
    this.share?.client.detach()
    const client = new PlayerLibraryShare({ library: libraryPort(library, sceneQuality) })
    this.share = { roomCode, client }
    return client
  }

  private dropShare(): void {
    this.share?.client.detach()
    this.share = null
  }

  getView(): ControllerView {
    return this.view
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Opens a room, with this tab's player as its host. */
  host(name: string, avatar: AvatarSpec): void {
    this.reset()
    // The host can't re-join its own room, so once it's closed there's no room to offer, not even an older one.
    forgetLastRoomCode()
    this.dropShare()
    const attempt = this.attempt
    void Promise.all([newIdentity(), openLibrary()]).then(([identity, library]) => {
      if (attempt !== this.attempt) return
      const room = new HostedRoom({ name, avatar, ...identity }, this.cache, library, () => {
        if (this.view.room !== room) return
        // Couldn't get a room code from the signaling server. Once the room's open, later errors are ignored.
        if (room.status === "error" && !room.roomCode) {
          analytics.track("host_result", { result: "error" })
          this.reset()
          return this.set({ error: "Couldn't create a room. Try again." })
        }
        if (room.roomCode && !this.view.roomCode) analytics.track("host_result", { result: "ok" })
        this.set({ roomCode: room.roomCode })
      })
      this.set({ client: room.client, room, roomCode: null, connection: "connected", error: null, libraryRoom: room.libraryRoom })
    })
  }

  join(roomCodeInput: string, name: string, avatar: AvatarSpec): void {
    this.reset()
    const roomCode = normalizeRoomCode(roomCodeInput)
    this.lastJoin = { roomCode, name, avatar }
    const attempt = this.attempt
    this.set({ connection: "connecting" })
    // Started now, so the deadline covers everything up to the host's answer.
    const watch = new JoinWatch((failure) => {
      if (attempt !== this.attempt) return
      analytics.track("join_result", { result: failure })
      this.reset()
      this.set({ error: JOIN_FAILURES[failure] })
    })
    this.joinWatch = watch
    void Promise.all([claimIdentity(roomCode), openLibrary()]).then(([{ identity, release }, library]) => {
      if (attempt !== this.attempt) return release()
      this.releaseIdentity = release
      const onStatus = (connection: ClientStatus) => {
        // Ignore status changes from a connection we've since dropped.
        if (attempt !== this.attempt) return
        // Until the host accepts us, the watch decides how the join ends.
        if (!this.joined) return
        this.set({ connection })
      }
      // onConnected only fires once the connection opens, after `client` below exists.
      const peer = new PeerJsClientTransport(
        roomCode,
        onStatus,
        () => {
          void client.join({ name, avatar, ...identity }).then((outcome) => {
            if (attempt !== this.attempt) return
            watch.succeeded()
            if (outcome.type === "JOINED") {
              // The name the host settled on, which it may have shortened.
              const joinedAs = client.getView().state?.players.find((p) => p.id === outcome.playerId)?.name ?? name
              rememberIdentity(roomCode, identity, joinedAs)
              this.joined = { roomCode, playerId: outcome.playerId }
              analytics.track("join_result", { result: "ok" })
              this.set({ connection: "connected", roomCode })
              return
            }
            analytics.track("join_result", { result: outcome.reason })
            if (outcome.reason === "not-recognized") forgetIdentity(roomCode, identity.playerId)
            this.reset()
            this.set({ connection: "disconnected", error: JOIN_REJECTIONS[outcome.reason] })
          })
        },
        watch,
      )
      // Library messages go to library sharing; the game never sees them.
      const share = this.shareFor(roomCode, library)
      const transport = tapClientTransport(
        peer,
        isLibraryMessage,
        (message) => {
          const clean = cleanLibraryMessage(message)
          if (clean) share.handle(clean)
        },
        (link) => share.useFileLink(link, (message) => peer.send(message)),
      )
      const client = new GameClient(transport, { sceneCache: this.cache, starterSource: starterPack.source, localSource: library.source, serveFiles: share.serve })
      this.set({ client, libraryRoom: share.room })
    })
  }

  /** Joins the last room again, as the same player. */
  rejoin(): void {
    if (this.lastJoin) this.join(this.lastJoin.roomCode, this.lastJoin.name, this.lastJoin.avatar)
  }

  /**
   * Leaving on purpose. The host closes the room for everyone. A player is
   * removed for good, unlike a dropped connection, which leaves them in
   * the game to re-join.
   */
  leave(): void {
    const { room, client } = this.view
    if (!room && client && this.joined) {
      client.leave()
      forgetIdentity(this.joined.roomCode, this.joined.playerId)
      // Hangs up by itself, after giving LEAVE_ROOM time to go out.
      this.view = { ...this.view, client: null }
    }
    this.dropShare()
    this.reset()
  }

  /** Back to the start, without telling the host anything, e.g. after the connection dropped. */
  reset(): void {
    this.attempt += 1
    this.joinWatch?.stop()
    this.joinWatch = null
    this.view.room?.close()
    this.view.client?.close()
    this.releaseIdentity?.()
    this.releaseIdentity = null
    this.joined = null
    this.set({ client: null, room: null, roomCode: null, connection: null, error: null, libraryRoom: null })
  }

  private set(change: Partial<ControllerView>): void {
    this.view = { ...this.view, ...change }
    for (const listener of this.listeners) listener()
  }
}
