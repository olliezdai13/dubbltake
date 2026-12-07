/**
 * In-memory stand-in for HostTransport, for testing connection-tracking,
 * broadcast, and targeted-send logic without touching PeerJS/WebRTC or a
 * real network (see HostTransport's docs). Not exported from the package's
 * index — it's a test double, not part of @dubbltake/shared's public API,
 * so production code can never accidentally depend on it.
 *
 * Test code drives it with simulateConnect/simulateDisconnect/
 * simulateIncomingMessage, standing in for the DataConnection events a real
 * implementation (e.g. PeerJsHostTransport) would react to instead.
 */

import type { FileLink } from "../file-transfer.js"
import type { HostTransport, PeerId } from "../host-transport.js"
import type { PeerMessage } from "../messages.js"

export interface SentEntry {
  peerId: PeerId
  message: PeerMessage
}

export class FakeHostTransport implements HostTransport {
  private readonly peers = new Set<PeerId>()
  private messageHandler: ((peerId: PeerId, message: PeerMessage) => void) | null = null
  private connectedHandler: ((peerId: PeerId) => void) | null = null
  private disconnectedHandler: ((peerId: PeerId) => void) | null = null
  private fileLinkHandler: ((peerId: PeerId, link: FileLink) => void) | null = null

  /** Every message actually delivered via sendTo/broadcast, in order. */
  readonly sentLog: SentEntry[] = []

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

  listPeers(): PeerId[] {
    return [...this.peers]
  }

  sendTo(peerId: PeerId, message: PeerMessage): void {
    if (!this.peers.has(peerId)) return
    this.sentLog.push({ peerId, message })
  }

  broadcast(message: PeerMessage): void {
    for (const peerId of this.peers) this.sendTo(peerId, message)
  }

  disconnect(peerId: PeerId): void {
    this.simulateDisconnect(peerId)
  }

  close(): void {
    for (const peerId of [...this.peers]) this.simulateDisconnect(peerId)
  }

  // --- Test-only driving methods below; not part of HostTransport. ---

  simulateConnect(peerId: PeerId): void {
    this.peers.add(peerId)
    this.connectedHandler?.(peerId)
  }

  simulateDisconnect(peerId: PeerId): void {
    if (!this.peers.has(peerId)) return
    this.peers.delete(peerId)
    this.disconnectedHandler?.(peerId)
  }

  simulateFileLink(peerId: PeerId, link: FileLink): void {
    this.fileLinkHandler?.(peerId, link)
  }

  simulateIncomingMessage(peerId: PeerId, message: PeerMessage): void {
    this.messageHandler?.(peerId, message)
  }
}
