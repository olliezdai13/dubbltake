/**
 * A host and its clients joined by an in-memory network, for end-to-end
 * tests of the game logic. Messages are queued and only delivered on
 * flush(), and each one goes through JSON on the way, as it would over a
 * real wire, so state that doesn't survive serialisation shows up as a
 * mismatch. Each client also gets a file link to the host, which copies
 * every file it carries. Test double only: not exported from the package
 * index.
 */

import type { ClientTransport } from "../client-transport.js"
import type { FileLink, FileLookup, RequestOptions } from "../file-transfer.js"
import type { HostTransport, PeerId } from "../host-transport.js"
import type { PeerMessage } from "../messages.js"
import { later } from "./fake-byte-channel.js"

type Envelope = { toHost: true; from: PeerId; message: PeerMessage } | { toHost: false; to: PeerId; message: PeerMessage }

/** One end of a file link. Files arrive a timer tick later, as copies, as they would over a wire. */
class FakeFileEnd implements FileLink {
  other!: FakeFileEnd
  /** Every file this end asked for, by sha256. */
  readonly requested: string[] = []
  private lookup: FileLookup = () => undefined
  private closeHandlers: (() => void)[] = []
  private closed = false

  request(sha256: string, { maxBytes }: RequestOptions): Promise<Uint8Array> {
    this.requested.push(sha256)
    return new Promise((resolve, reject) =>
      later(() => {
        void (async () => {
          const bytes = this.closed ? undefined : await this.other.lookup(sha256)
          if (!bytes || bytes.length > maxBytes || this.closed) reject(new Error("unavailable"))
          else resolve(bytes.slice())
        })()
      }),
    )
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

export class FakeNetwork {
  private readonly queue: Envelope[] = []
  private readonly clients = new Map<PeerId, FakeNetworkClient>()
  readonly host = new FakeNetworkHost(this)

  /** A client's end, connected to the host straight away, with its file link. */
  connect(peerId: PeerId): FakeNetworkClient {
    const hostEnd = new FakeFileEnd()
    const clientEnd = new FakeFileEnd()
    hostEnd.other = clientEnd
    clientEnd.other = hostEnd
    const client = new FakeNetworkClient(this, peerId, clientEnd)
    this.clients.set(peerId, client)
    this.host.peerConnected(peerId, hostEnd)
    return client
  }

  /** A dropped connection: nothing more is delivered either way. */
  drop(peerId: PeerId): void {
    const client = this.clients.get(peerId)
    if (!client) return
    this.clients.delete(peerId)
    client.files.close()
    this.host.peerDisconnected(peerId)
  }

  isConnected(peerId: PeerId): boolean {
    return this.clients.has(peerId)
  }

  /** @internal Delivers what's already queued for these clients, as a flushing hang-up would. */
  deliverQueuedTo(peerIds: readonly PeerId[]): void {
    const to = new Set(peerIds)
    const rest: Envelope[] = []
    for (const envelope of this.queue.splice(0)) {
      if (!envelope.toHost && to.has(envelope.to)) this.clients.get(envelope.to)?.deliver(envelope.message)
      else rest.push(envelope)
    }
    this.queue.push(...rest)
  }

  /** @internal */
  enqueue(envelope: Envelope): void {
    this.queue.push(JSON.parse(JSON.stringify(envelope)) as Envelope)
  }

  /**
   * Delivers every queued message, and any they lead to, until the network
   * is quiet. Waits for timers between rounds, so async work (key and file
   * hashing, file fetches) can finish and send what it sends.
   */
  async flush(): Promise<void> {
    for (let quietRounds = 0; quietRounds < 3; ) {
      if (this.queue.length === 0) {
        quietRounds++
        await new Promise<void>((resolve) => later(resolve, 5))
        continue
      }
      quietRounds = 0
      const envelope = this.queue.shift()!
      if (envelope.toHost) {
        if (this.clients.has(envelope.from)) this.host.deliver(envelope.from, envelope.message)
      } else {
        this.clients.get(envelope.to)?.deliver(envelope.message)
      }
    }
  }
}

export class FakeNetworkHost implements HostTransport {
  private messageHandler: (peerId: PeerId, message: PeerMessage) => void = () => {}
  private connectedHandler: (peerId: PeerId) => void = () => {}
  private disconnectedHandler: (peerId: PeerId) => void = () => {}
  private fileLinkHandler: (peerId: PeerId, link: FileLink) => void = () => {}
  private readonly peers = new Set<PeerId>()
  private readonly network: FakeNetwork

  constructor(network: FakeNetwork) {
    this.network = network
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
  listPeers(): PeerId[] {
    return [...this.peers]
  }
  sendTo(peerId: PeerId, message: PeerMessage): void {
    if (this.peers.has(peerId)) this.network.enqueue({ toHost: false, to: peerId, message })
  }
  broadcast(message: PeerMessage): void {
    for (const peerId of this.peers) this.sendTo(peerId, message)
  }
  disconnect(peerId: PeerId): void {
    this.network.drop(peerId)
  }
  /** Hangs up on everyone, after their last messages go out (like the real transport, which flushes). */
  close(): void {
    this.network.deliverQueuedTo([...this.peers])
    for (const peerId of [...this.peers]) this.network.drop(peerId)
  }

  /** @internal */
  peerConnected(peerId: PeerId, files: FileLink): void {
    this.peers.add(peerId)
    this.connectedHandler(peerId)
    this.fileLinkHandler(peerId, files)
  }
  /** @internal */
  peerDisconnected(peerId: PeerId): void {
    if (this.peers.delete(peerId)) this.disconnectedHandler(peerId)
  }
  /** @internal */
  deliver(peerId: PeerId, message: PeerMessage): void {
    this.messageHandler(peerId, message)
  }
}

export class FakeNetworkClient implements ClientTransport {
  private messageHandler: (message: PeerMessage) => void = () => {}
  private readonly network: FakeNetwork
  readonly peerId: PeerId
  /** This client's end of its file link. */
  readonly files: FakeFileEnd

  constructor(network: FakeNetwork, peerId: PeerId, files: FakeFileEnd) {
    this.network = network
    this.peerId = peerId
    this.files = files
  }

  onMessage(handler: (message: PeerMessage) => void): void {
    this.messageHandler = handler
  }
  onFileLink(handler: (link: FileLink) => void): void {
    handler(this.files)
  }
  send(message: PeerMessage): void {
    if (this.network.isConnected(this.peerId)) this.network.enqueue({ toHost: true, from: this.peerId, message })
  }
  close(): void {
    this.network.drop(this.peerId)
  }

  /** @internal */
  deliver(message: PeerMessage): void {
    this.messageHandler(message)
  }
}
