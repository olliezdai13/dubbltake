/**
 * The seam host-authoritative game logic talks to the network through: the
 * host never calls PeerJS or WebRTC APIs directly from game logic, only
 * through an interface like this one.
 *
 * Lives in @dubbltake/shared (not packages/web) because it must stay
 * implementable by something other than a browser (e.g. a future Node
 * server process) without the reducer caring which. The host's own player
 * is one of its peers too, joined over a LocalPeerTransport.
 */

import type { FileLink } from "./file-transfer.js"
import type { PeerMessage } from "./messages.js"

/** Opaque id a transport implementation assigns to a connected peer. */
export type PeerId = string

export interface HostTransport {
  /**
   * Registers the handler called whenever a message arrives from a
   * connected peer. Overwrites any previously registered handler.
   */
  onMessage(handler: (peerId: PeerId, message: PeerMessage) => void): void

  /**
   * Registers the handler called when a new peer finishes connecting.
   * Overwrites any previously registered handler.
   */
  onPeerConnected(handler: (peerId: PeerId) => void): void

  /**
   * Registers the handler called when a connected peer disconnects
   * (closes, errors out, or is otherwise dropped). Overwrites any
   * previously registered handler.
   */
  onPeerDisconnected(handler: (peerId: PeerId) => void): void

  /**
   * Registers the handler called when a peer's file link opens: kept apart
   * from game messages (over PeerJS, a FileTransfer on its own channel), so
   * files never delay them. It may open before or after the peer counts as
   * connected. Overwrites any previously registered handler.
   */
  onFileLink(handler: (peerId: PeerId, link: FileLink) => void): void

  /** Ids of every peer currently connected. */
  listPeers(): PeerId[]

  /**
   * Sends a message to one specific connected peer. No-ops if that peer
   * isn't currently connected (e.g. it already disconnected).
   */
  sendTo(peerId: PeerId, message: PeerMessage): void

  /**
   * Drops one peer, e.g. an old connection of a player who has re-joined
   * on a new one. Fires the disconnected handler like any other drop.
   */
  disconnect(peerId: PeerId): void

  /** Sends a message to every currently connected peer. */
  broadcast(message: PeerMessage): void

  /** Disconnects every peer and releases the transport's resources. */
  close(): void
}
