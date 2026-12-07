/**
 * The host's own player, joined to the host on the same machine. Wraps the
 * room's real HostTransport and adds one more peer, whose other end is an
 * ordinary ClientTransport. So the host plays through the same GameClient
 * as everyone else, and HostSession can't tell the host player's
 * connection from any other.
 *
 * Game messages are handed over as they are, a microtask later, like a
 * network that's very fast: never in the middle of the sender's own work,
 * so an action and the intents it leads to stay in order. Files go across
 * directly, by reference, so the host's scene and takes are never copied.
 */

import type { ClientTransport } from "./client-transport.js"
import { abortError } from "./abort.js"
import type { FileLink, FileLookup, RequestOptions } from "./file-transfer.js"
import type { HostTransport, PeerId } from "./host-transport.js"
import type { PeerMessage } from "./messages.js"

/** The local player's peer id. Real transports' ids are random, so this can't clash. */
export const LOCAL_PEER_ID: PeerId = "local"

const later = (fn: () => void): void => void Promise.resolve().then(fn)

/** One end of a file link between two objects on the same machine. */
class LocalFileEnd implements FileLink {
  other!: LocalFileEnd
  private lookup: FileLookup = () => undefined
  private closeHandlers: (() => void)[] = []
  private closed = false

  request(sha256: string, { maxBytes, onProgress, signal }: RequestOptions): Promise<Uint8Array> {
    if (this.closed) return Promise.reject(new Error("File link is closed"))
    if (signal?.aborted) return Promise.reject(abortError())
    const found = this.other.lookup(sha256)
    const answer = (bytes: Uint8Array | undefined): Uint8Array => {
      if (signal?.aborted) throw abortError()
      if (!bytes) throw new Error("The other end doesn't have this file")
      if (bytes.length > maxBytes) throw new Error(`File is ${bytes.length} bytes, over the ${maxBytes} byte limit`)
      onProgress?.({ received: bytes.length, total: bytes.length })
      return bytes
    }
    // Answered straight away when the other end has it in memory; later when it reads it from storage.
    if (!(found instanceof Promise)) {
      try {
        return Promise.resolve(answer(found))
      } catch (e) {
        return Promise.reject(e)
      }
    }
    return found.then(answer)
  }

  serve(lookup: FileLookup): void {
    this.lookup = lookup
  }

  onClose(handler: () => void): void {
    if (this.closed) handler()
    else this.closeHandlers.push(handler)
  }

  close(): void {
    for (const end of [this, this.other]) {
      if (end.closed) continue
      end.closed = true
      for (const handler of end.closeHandlers.splice(0)) handler()
    }
  }
}

function localFileLink(): [LocalFileEnd, LocalFileEnd] {
  const a = new LocalFileEnd()
  const b = new LocalFileEnd()
  a.other = b
  b.other = a
  return [a, b]
}

export class LocalPeerTransport implements HostTransport {
  /** The local player's end: hand it to their GameClient. */
  readonly client: ClientTransport
  private readonly remote: HostTransport
  private messageHandler: (peerId: PeerId, message: PeerMessage) => void = () => {}
  private connectedHandler: (peerId: PeerId) => void = () => {}
  private disconnectedHandler: (peerId: PeerId) => void = () => {}
  private fileLinkHandler: (peerId: PeerId, link: FileLink) => void = () => {}
  private clientMessageHandler: (message: PeerMessage) => void = () => {}
  private clientFileLinkHandler: ((link: FileLink) => void) | null = null
  /** The two ends of the file link while the local player is connected. */
  private files: [LocalFileEnd, LocalFileEnd] | null = null
  private connected = false

  constructor(remote: HostTransport) {
    this.remote = remote
    const self = this
    this.client = {
      onMessage(handler) {
        self.clientMessageHandler = handler
      },
      onFileLink(handler) {
        self.clientFileLinkHandler = handler
        if (self.files) handler(self.files[1])
      },
      send(message) {
        if (self.connected) later(() => self.connected && self.messageHandler(LOCAL_PEER_ID, message))
      },
      close() {
        self.disconnectLocal()
      },
    }
  }

  /** Connects the local player. Call once the session has registered its handlers. */
  connect(): void {
    if (this.connected) return
    this.connected = true
    this.files = localFileLink()
    this.connectedHandler(LOCAL_PEER_ID)
    this.fileLinkHandler(LOCAL_PEER_ID, this.files[0])
    this.clientFileLinkHandler?.(this.files[1])
  }

  onMessage(handler: (peerId: PeerId, message: PeerMessage) => void): void {
    this.messageHandler = handler
    this.remote.onMessage(handler)
  }

  onPeerConnected(handler: (peerId: PeerId) => void): void {
    this.connectedHandler = handler
    this.remote.onPeerConnected(handler)
  }

  onPeerDisconnected(handler: (peerId: PeerId) => void): void {
    this.disconnectedHandler = handler
    this.remote.onPeerDisconnected(handler)
  }

  onFileLink(handler: (peerId: PeerId, link: FileLink) => void): void {
    this.fileLinkHandler = handler
    this.remote.onFileLink(handler)
  }

  listPeers(): PeerId[] {
    return [...(this.connected ? [LOCAL_PEER_ID] : []), ...this.remote.listPeers()]
  }

  sendTo(peerId: PeerId, message: PeerMessage): void {
    if (peerId !== LOCAL_PEER_ID) return this.remote.sendTo(peerId, message)
    if (this.connected) later(() => this.connected && this.clientMessageHandler(message))
  }

  broadcast(message: PeerMessage): void {
    this.sendTo(LOCAL_PEER_ID, message)
    this.remote.broadcast(message)
  }

  disconnect(peerId: PeerId): void {
    if (peerId === LOCAL_PEER_ID) this.disconnectLocal()
    else this.remote.disconnect(peerId)
  }

  close(): void {
    this.remote.close()
    this.disconnectLocal()
  }

  private disconnectLocal(): void {
    if (!this.connected) return
    this.connected = false
    this.files?.[0].close()
    this.files = null
    this.disconnectedHandler(LOCAL_PEER_ID)
  }
}
