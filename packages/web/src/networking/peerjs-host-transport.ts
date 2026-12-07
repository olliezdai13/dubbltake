/**
 * PeerJS/WebRTC-backed implementation of @dubbltake/shared's
 * HostTransport. Tracks every simultaneously connected client in a Map
 * keyed by PeerJS's own per-connection peer id.
 *
 * Each client opens two connections: one for game messages and one for
 * files. If either drops, or the game connection goes quiet (see
 * ./heartbeat.ts), the client is dropped as a whole.
 *
 * Room-code generation/retry/ICE config comes from ./peer-config.ts.
 */

import Peer, { PeerErrorType, type DataConnection } from "peerjs"
import { FileTransfer, type FileLink, type HostTransport, type PeerId, type PeerMessage } from "@dubbltake/shared"
import { dataChannelByteChannel } from "./data-channel-byte-channel"
import { Heartbeat, isHeartbeat } from "./heartbeat"
import { BROKER_LINK_ERRORS, brokerRetryDelay } from "./broker-retry"
import { FILES_CHANNEL_LABEL, MAX_HOST_RETRIES, PEER_OPTIONS, ROOM_PREFIX, generateRoomCode } from "./peer-config"

export type HostStatus = "connecting" | "waiting" | "error"

export class PeerJsHostTransport implements HostTransport {
  private readonly connections = new Map<PeerId, DataConnection>()
  private readonly fileConnections = new Map<PeerId, DataConnection>()
  private readonly heartbeats = new Map<PeerId, Heartbeat>()
  private peer: Peer | null = null
  /** The pending attempt to get the room code back from the broker, if any. */
  private brokerRetry: ReturnType<typeof setTimeout> | null = null
  private brokerAttempts = 0
  private messageHandler: ((peerId: PeerId, message: PeerMessage) => void) | null = null
  private connectedHandler: ((peerId: PeerId) => void) | null = null
  private disconnectedHandler: ((peerId: PeerId) => void) | null = null
  private fileLinkHandler: ((peerId: PeerId, link: FileLink) => void) | null = null

  private readonly onCodeAssigned: (code: string) => void
  private readonly onStatusChange: (status: HostStatus) => void

  constructor(onCodeAssigned: (code: string) => void, onStatusChange: (status: HostStatus) => void) {
    this.onCodeAssigned = onCodeAssigned
    this.onStatusChange = onStatusChange
    // Closing the tab: hang up properly so clients hear about it at once.
    window.addEventListener("pagehide", this.close)
    document.addEventListener("visibilitychange", this.onVisible)
    this.start(MAX_HOST_RETRIES)
  }

  private start(retriesLeft: number): void {
    const code = generateRoomCode()
    const peer = new Peer(ROOM_PREFIX + code, PEER_OPTIONS)
    this.peer = peer

    let opened = false
    peer.on("open", () => {
      opened = true
      this.brokerAttempts = 0
      this.cancelBrokerRetry()
      this.onCodeAssigned(code)
      this.onStatusChange("waiting")
    })
    peer.on("connection", (conn) => this.acceptConnection(conn))
    // The broker forgot our room code (see broker-retry.ts): get it back, so new players can still join.
    peer.on("disconnected", () => this.scheduleBrokerRetry())
    peer.on("error", (err) => {
      // A collision on our own room code (someone else already holds it on
      // the shared broker) just needs a new code, not a hard failure.
      if (!opened && err.type === PeerErrorType.UnavailableID && retriesLeft > 0) {
        peer.destroy()
        this.start(retriesLeft - 1)
        return
      }
      // Once the room is open, a dropped broker link is retried, not fatal.
      if (opened && BROKER_LINK_ERRORS.has(err.type)) return this.scheduleBrokerRetry()
      this.onStatusChange("error")
    })
  }

  /** Re-registers the room code with the broker after a wait, unless a retry is already waiting. */
  private scheduleBrokerRetry(): void {
    if (this.brokerRetry !== null) return
    const delay = brokerRetryDelay(this.brokerAttempts)
    this.brokerRetry = setTimeout(() => {
      this.brokerRetry = null
      this.retryBrokerNow()
    }, delay)
  }

  private retryBrokerNow(): void {
    const peer = this.peer
    if (!peer || peer.destroyed || !peer.disconnected) return
    this.brokerAttempts += 1
    peer.reconnect()
    // If this attempt fails, PeerJS reports an error or disconnects again; if it reports
    // neither, make sure another attempt still follows.
    this.scheduleBrokerRetry()
  }

  private cancelBrokerRetry(): void {
    if (this.brokerRetry !== null) clearTimeout(this.brokerRetry)
    this.brokerRetry = null
  }

  /** Coming back to a background tab: don't wait out the backoff if the broker link is down. */
  private readonly onVisible = (): void => {
    if (document.visibilityState !== "visible" || !this.peer?.disconnected) return
    this.cancelBrokerRetry()
    this.retryBrokerNow()
  }

  private acceptConnection(conn: DataConnection): void {
    if (conn.label === FILES_CHANNEL_LABEL) return this.acceptFileConnection(conn)
    const peerId = conn.peer
    // The connection isn't usable until 'open' fires, even though the
    // 'connection' event hands it to us synchronously.
    conn.on("open", () => {
      this.connections.set(peerId, conn)
      this.heartbeats.set(peerId, new Heartbeat((beat) => conn.open && conn.send(beat), () => this.removeConnection(peerId)))
      this.connectedHandler?.(peerId)
    })
    conn.on("data", (data) => {
      this.heartbeats.get(peerId)?.heard()
      if (isHeartbeat(data)) return
      // PeerJS deserializes the payload for us; we trust it matches
      // PeerMessage since both ends of this app only ever send PeerMessages.
      // Runtime schema validation is out of scope here.
      this.messageHandler?.(peerId, data as PeerMessage)
    })
    conn.on("close", () => this.removeConnection(peerId))
    conn.on("error", () => this.removeConnection(peerId))
  }

  private acceptFileConnection(conn: DataConnection): void {
    const peerId = conn.peer
    conn.on("open", () => {
      this.fileConnections.set(peerId, conn)
      this.fileLinkHandler?.(peerId, new FileTransfer(dataChannelByteChannel(conn.dataChannel, conn.peerConnection)))
    })
    conn.on("close", () => this.removeConnection(peerId))
    conn.on("error", () => this.removeConnection(peerId))
  }

  private removeConnection(peerId: PeerId): void {
    // Forget both before closing either, as closing one fires its close event, which calls this again.
    const files = this.fileConnections.get(peerId)
    const game = this.connections.get(peerId)
    this.fileConnections.delete(peerId)
    this.connections.delete(peerId)
    this.heartbeats.get(peerId)?.stop()
    this.heartbeats.delete(peerId)
    files?.close()
    game?.close()
    if (game) this.disconnectedHandler?.(peerId)
  }

  onMessage(handler: (peerId: PeerId, message: PeerMessage) => void): void {
    this.messageHandler = handler
  }

  onPeerConnected(handler: (peerId: PeerId) => void): void {
    this.connectedHandler = handler
  }

  onPeerDisconnected(handler: (peerId: PeerId) => void): void {
    this.disconnectedHandler = handler
  }

  onFileLink(handler: (peerId: PeerId, link: FileLink) => void): void {
    this.fileLinkHandler = handler
  }

  disconnect(peerId: PeerId): void {
    this.removeConnection(peerId)
  }

  listPeers(): PeerId[] {
    return [...this.connections.keys()]
  }

  sendTo(peerId: PeerId, message: PeerMessage): void {
    const conn = this.connections.get(peerId)
    if (conn?.open) conn.send(message)
  }

  broadcast(message: PeerMessage): void {
    for (const peerId of this.connections.keys()) this.sendTo(peerId, message)
  }

  readonly close = (): void => {
    window.removeEventListener("pagehide", this.close)
    document.removeEventListener("visibilitychange", this.onVisible)
    this.cancelBrokerRetry()
    for (const beat of this.heartbeats.values()) beat.stop()
    this.heartbeats.clear()
    // Game channels flush first, so a last message (the room closing) still goes out.
    for (const conn of this.connections.values()) conn.close({ flush: true })
    for (const conn of this.fileConnections.values()) conn.close()
    this.connections.clear()
    this.fileConnections.clear()
    this.peer?.destroy()
  }
}
