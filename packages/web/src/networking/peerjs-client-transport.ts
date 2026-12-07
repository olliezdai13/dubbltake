/**
 * PeerJS/WebRTC-backed implementation of @dubbltake/shared's
 * ClientTransport: two data connections from a client to the host, one for
 * game messages and one for files. Losing either, or the game connection
 * going quiet (see ./heartbeat.ts), counts as disconnecting.
 */

import Peer, { type DataConnection } from "peerjs"
import { FileTransfer, type ClientTransport, type FileLink, type PeerId, type PeerMessage } from "@dubbltake/shared"
import { dataChannelByteChannel } from "./data-channel-byte-channel"
import { Heartbeat, isHeartbeat } from "./heartbeat"
import type { JoinProgress } from "./join-watch"
import { FILES_CHANNEL_LABEL, GAME_CHANNEL_LABEL, PEER_OPTIONS, ROOM_PREFIX, normalizeRoomCode } from "./peer-config"

export type ClientStatus = "connecting" | "connected" | "disconnected" | "error"

export class PeerJsClientTransport implements ClientTransport {
  private readonly peer: Peer
  private conn: DataConnection | null = null
  private filesConn: DataConnection | null = null
  private fileLink: FileLink | null = null
  private heartbeat: Heartbeat | null = null
  private messageHandler: ((message: PeerMessage) => void) | null = null
  private fileLinkHandler: ((link: FileLink) => void) | null = null

  /**
   * @param onConnected called with this client's own peer id (the id the
   *   host tags our messages with) once the connection to the host is open.
   * @param progress told how far the join gets, so a JoinWatch can end one
   *   that PeerJS would leave hanging (./join-watch.ts).
   */
  constructor(
    roomCode: string,
    onStatusChange: (status: ClientStatus) => void,
    onConnected: (ownId: PeerId) => void,
    progress: JoinProgress,
  ) {
    const peer = new Peer(PEER_OPTIONS)
    this.peer = peer
    onStatusChange("connecting")
    // Closing the tab: hang up properly so the host hears about it at once.
    window.addEventListener("pagehide", this.close)

    peer.on("open", (ownId) => {
      progress.brokerOpened()
      const hostId = ROOM_PREFIX + normalizeRoomCode(roomCode)
      const conn = peer.connect(hostId, { label: GAME_CHANNEL_LABEL, reliable: true })
      this.conn = conn
      // ICE only starts checking once the host has answered our offer.
      conn.on("iceStateChanged", (state) => {
        if (state === "checking" || state === "connected" || state === "completed") progress.hostAnswered()
      })
      // The connection isn't usable until 'open' fires.
      conn.on("open", () => {
        progress.channelOpened()
        this.heartbeat = new Heartbeat((beat) => conn.open && conn.send(beat), () => conn.close())
        onConnected(ownId)
        onStatusChange("connected")
      })
      // Trusted to be a PeerMessage, same as on the host side.
      conn.on("data", (data) => {
        this.heartbeat?.heard()
        if (!isHeartbeat(data)) this.messageHandler?.(data as PeerMessage)
      })
      conn.on("close", () => {
        this.heartbeat?.stop()
        progress.connectionLost()
        onStatusChange("disconnected")
      })
      conn.on("error", () => {
        progress.connectionLost()
        onStatusChange("error")
      })

      // Raw, so PeerJS passes our binary frames through untouched.
      const files = peer.connect(hostId, { label: FILES_CHANNEL_LABEL, serialization: "raw", reliable: true })
      this.filesConn = files
      files.on("open", () => {
        this.fileLink = new FileTransfer(dataChannelByteChannel(files.dataChannel, files.peerConnection))
        this.fileLinkHandler?.(this.fileLink)
      })
      files.on("close", () => conn.close())
      files.on("error", () => {
        progress.connectionLost()
        onStatusChange("error")
      })
    })
    // "peer-unavailable" (no room with that code) arrives here, not on the connection.
    peer.on("error", (err) => {
      progress.peerError(err.type)
      onStatusChange("error")
    })
  }

  onMessage(handler: (message: PeerMessage) => void): void {
    this.messageHandler = handler
  }

  onFileLink(handler: (link: FileLink) => void): void {
    this.fileLinkHandler = handler
    if (this.fileLink) handler(this.fileLink)
  }

  send(message: PeerMessage): void {
    if (this.conn?.open) this.conn.send(message)
  }

  readonly close = (): void => {
    window.removeEventListener("pagehide", this.close)
    this.heartbeat?.stop()
    this.conn?.close()
    this.filesConn?.close()
    this.peer.destroy()
  }
}
