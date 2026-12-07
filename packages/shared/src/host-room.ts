/**
 * Running a room on this machine: the HostSession, the files it serves to
 * players, and the host's own player, who joins it like anyone else
 * through a GameClient over a LocalPeerTransport. Only what belongs to the
 * machine running the room is here (opening a scene file, closing the
 * room); playing goes through `client`, the same on every machine.
 *
 * Scenes come from a .dubbl file the host opens (openScene) or from the
 * starter pack (addStarterScene), which the room lists from its manifest
 * alone: every player, the host included, then downloads the media
 * straight from the starter scenes host.
 *
 * The room and the host's client share one SceneCache, so the scene the
 * host opens is already "fetched" for their client, and takes cross the
 * local link by reference: neither is ever copied.
 */

import type { JoinRequest, GameClientOptions } from "./game-client.js"
import { GameClient } from "./game-client.js"
import type { FileSource } from "./file-source.js"
import { describeSelectedScene, MAX_SCENES, type SelectedScene } from "./game-state.js"
import type { FileLink } from "./file-transfer.js"
import { HostSession, type HostSessionOptions } from "./host-session.js"
import type { HostTransport, PeerId } from "./host-transport.js"
import { LOCAL_PEER_ID, LocalPeerTransport } from "./local-link.js"
import { SceneCache, SceneFetcher } from "./scene-fetch.js"
import { unpackDubbl, type ScenePackage } from "./scene-package.js"
import { cleanLibraryMessage, isLibraryMessage, LibraryShareHost, type LibraryPort } from "./library-share.js"
import { tapHostTransport } from "./message-tap.js"

export interface HostRoomOptions {
  /** Who the host player joins as. */
  host: JoinRequest
  /** Scenes on this machine, which the room serves to players. Shared with the host's client. */
  sceneCache?: SceneCache
  session?: Omit<HostSessionOptions, "fetchFile">
  client?: Omit<GameClientOptions, "sceneCache" | "starterSource">
  /** The starter scenes host. Needed to add starter scenes; players are given their own. */
  starterSource?: FileSource
  /** The host's scene library, listed to the room, and where the host gets players' scenes into (library-share.ts). Without one, nothing is listed. */
  library?: LibraryPort
}

export class HostRoom {
  readonly session: HostSession
  /** The host player's client. */
  readonly client: GameClient
  private readonly transport: LocalPeerTransport
  private readonly cache: SceneCache
  private readonly starterSource: FileSource | undefined
  /** For starter scenes' manifests. */
  private readonly fetcher: SceneFetcher
  /** Each peer's latest file link. A peer that re-joins gets a new one. */
  private readonly links = new Map<PeerId, FileLink>()
  /** Everyone's scenes in the room, if the host has a library: listing them, and getting players' scenes. */
  readonly library: LibraryShareHost | null
  /** Each connected remote player's connection, to notice joins and re-joins. */
  private connectedPeers = new Map<string, PeerId>()

  /** @param transport the room's connection to everyone else, e.g. PeerJS. */
  constructor(transport: HostTransport, options: HostRoomOptions) {
    this.cache = options.sceneCache ?? new SceneCache()
    this.starterSource = options.starterSource
    this.fetcher = new SceneFetcher(this.cache)
    const port = options.library
    // Library messages go to the room's listing; the game never sees them.
    const remote = tapHostTransport(transport, isLibraryMessage, (peerId, message) => {
      const clean = cleanLibraryMessage(message)
      if (clean) this.library?.receive(peerId, clean)
    })
    this.library = port
      ? new LibraryShareHost({
          library: port,
          send: (peerId, message) => remote.sendTo(peerId, message),
          players: () => this.remotePeers(),
          hostId: () => this.session.playerIdOf(LOCAL_PEER_ID),
          link: (peerId) => this.links.get(peerId),
        })
      : null
    this.transport = new LocalPeerTransport(remote)
    this.transport.onFileLink((peerId, link) => this.serveFiles(peerId, link))
    this.session = new HostSession(this.transport, LOCAL_PEER_ID, {
      ...options.session,
      fetchFile: (peerId, sha256, maxBytes) =>
        this.links.get(peerId)?.request(sha256, { maxBytes }) ?? Promise.reject(new Error("No file link")),
    })
    this.client = new GameClient(this.transport.client, {
      ...options.client,
      sceneCache: this.cache,
      starterSource: options.starterSource,
    })
    this.transport.connect()
    void this.client.join(options.host)
    if (this.library) this.session.subscribe(() => this.noticeJoins())
  }

  /**
   * Opens a .dubbl file and adds it to the end of the lobby's scenes, unless
   * it's already there or the list is full (MAX_SCENES). Rejects if the
   * file can't be read. Removing and reordering scenes is a settings
   * change, like any other.
   */
  async openScene(bytes: Uint8Array): Promise<ScenePackage> {
    const pkg = await unpackDubbl(bytes)
    this.addScene(pkg)
    return pkg
  }

  /** Adds a scene already unpacked and checked, as openScene does. */
  addScene(pkg: ScenePackage): void {
    this.cache.add(pkg)
    this.addToSettings(describeSelectedScene(pkg.sceneHash, pkg.manifest))
  }

  /**
   * Adds a starter scene as soon as its manifest is here and checked, a
   * few KB. Players, the host's own client included, then fetch its media
   * from the starter scenes host, like any scene in the list. Rejects if
   * the manifest can't be had or read.
   */
  async addStarterScene(sceneHash: string): Promise<void> {
    if (!this.starterSource) throw new Error("This room has no starter scenes host")
    const manifest = await this.fetcher.getManifest(sceneHash, this.starterSource)
    this.addToSettings(describeSelectedScene(sceneHash, manifest, "starter"))
  }

  /** To the end of the lobby's scenes, unless it's already there or the list is full. */
  private addToSettings(scene: SelectedScene): void {
    const { scenes } = this.session.getState().settings
    if (scenes.length < MAX_SCENES && !scenes.some((s) => s.sceneHash === scene.sceneHash)) {
      this.client.submit({ type: "UPDATE_SETTINGS", settings: { scenes: [...scenes, scene] } })
    }
  }

  /** Ends the game for everyone, telling them first so they know it was on purpose. */
  close(): void {
    this.library?.close()
    this.transport.broadcast({ type: "ROOM_CLOSED" })
    this.session.close()
    this.transport.close()
    this.client.close()
  }

  /** Each remote player who has joined and is connected now, by player id, with their connection. */
  private remotePeers(): Map<string, PeerId> {
    const peers = new Map<string, PeerId>()
    for (const p of this.session.getState().players) {
      const peerId = p.connected ? this.session.peerIdOf(p.id) : undefined
      if (peerId && peerId !== LOCAL_PEER_ID) peers.set(p.id, peerId)
    }
    return peers
  }

  /** Lists the room's scenes again when players join, re-join or leave. */
  private noticeJoins(): void {
    const now = this.remotePeers()
    const before = this.connectedPeers
    this.connectedPeers = now
    const same = now.size === before.size && [...now].every(([playerId, peerId]) => before.get(playerId) === peerId)
    if (!same) this.library?.playersChanged()
  }

  private serveFiles(peerId: PeerId, link: FileLink): void {
    // Only players who have joined get files: a scene hash alone isn't permission.
    // Library files only for scenes someone in the room lists (library-share.ts).
    link.serve((sha256) => {
      if (this.session.playerIdOf(peerId) === undefined) return undefined
      return this.cache.getFile(sha256) ?? this.session.getTakeFile(sha256) ?? this.library?.lookup(peerId, sha256)
    })
    this.links.set(peerId, link)
    this.library?.room.refresh()
    link.onClose(() => {
      if (this.links.get(peerId) === link) this.links.delete(peerId)
      this.library?.peerGone(peerId)
    })
  }
}
