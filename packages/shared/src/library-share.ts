/**
 * Everyone's scenes in the room, without files on disk.
 *
 * Each player lists their own library to the host (catalog-level only: names,
 * lengths, pictures), and the host lists the room's scenes, its own and every
 * player's, back to everyone. Anyone can get any listed scene straight into
 * their own library: the host from the player who has it, a player from the
 * host, who passes on a scene only another player has. Players pull; nobody is
 * asked anything they didn't start.
 *
 * The listings are a side channel next to the game: they never touch game state
 * or the reducer, since a library is a player's own, not the room's. They're
 * split off the game channel before the game's sessions see them
 * (message-tap.ts), and both ends still only talk through the transports. Files
 * go over the existing file links, receiver-driven like scene downloads, so a
 * player only ever asks for what they lack, and a player who drops carries on
 * from where they were once they re-join.
 */

import { abortError, Canceller, isAbortError, type AbortSignalLike } from "./abort.js"
import { fallbackSource, type FileSource } from "./file-source.js"
import type { FileLink, FileLookup } from "./file-transfer.js"
import { isToken } from "./intent-validation.js"
import { isLicenceId, type LicenceId } from "./licences.js"
import type { PeerId } from "./host-transport.js"
import { MANIFEST_MAX_BYTES, parseManifest, SceneCache, SceneFetcher } from "./scene-fetch.js"
import { parseModifiedAt, sceneFiles, sceneSourceTitle, SCENE_LIMITS, THUMBNAIL } from "./scene.js"
import type { ScenePackage } from "./scene-package.js"
import type { LibraryScene, SceneLibrary } from "./scene-library.js"
import { oneLine } from "./text.js"
import { VIDEO_QUALITY_IDS, type VideoQualityId } from "./video-quality.js"

// --- What travels ---

/** A scene as another player sees it before having it: what a tile and its details need. No media. */
export interface SharedSceneInfo {
  sceneHash: string
  /** The manifest's id: stays the same across versions. */
  id: string
  title: string
  /** The film or show it's cut from. */
  pack?: string
  durationMs: number
  roles: number
  lines: number
  bytes: number
  quality?: VideoQualityId
  modifiedAt?: string
  thumbnailSha256?: string
  licence?: LicenceId
}

/** A scene someone else in the room has. */
export interface RoomScene extends SharedSceneInfo {
  /** Who has it, by player id: the host first when they do, then players in the order they joined. Never the one it's listed to. */
  owners: string[]
}

export function sharedInfoOf(scene: LibraryScene): SharedSceneInfo {
  const { manifest } = scene
  const pack = oneLine(sceneSourceTitle(manifest), SCENE_LIMITS.maxNameLength)
  return {
    sceneHash: scene.sceneHash,
    id: manifest.id,
    title: manifest.title,
    ...(pack && { pack }),
    durationMs: manifest.media.original.durationMs,
    roles: scene.roles,
    lines: scene.lines,
    bytes: scene.bytes,
    ...(scene.quality && { quality: scene.quality }),
    ...(manifest.modifiedAt && { modifiedAt: manifest.modifiedAt }),
    ...(manifest.thumbnail && { thumbnailSha256: manifest.thumbnail.sha256 }),
    ...(manifest.rights && { licence: manifest.rights.licence }),
  }
}

/** The most scenes one player's listing carries. A few hundred bytes each, so a few hundred KB at most. */
export const LIBRARY_LIST_MAX = 1000
/** The most scenes the room's listing carries, everyone's together. */
export const ROOM_LIST_MAX = 2000
/** The most owners one scene in the room's listing names: more than a room holds. */
const OWNERS_MAX = 16

/** Player to host: their library, sent when they connect and whenever it changes. */
export interface LibraryCatalogMessage {
  type: "LIB_CATALOG"
  scenes: SharedSceneInfo[]
}

/** Host to player: everyone else's scenes, sent when they join and whenever any library in the room changes. */
export interface LibraryRoomMessage {
  type: "LIB_ROOM"
  scenes: RoomScene[]
}

export type LibraryMessage = LibraryCatalogMessage | LibraryRoomMessage

/** Whether a message off the wire belongs to the library side channel (checked or not). */
export function isLibraryMessage(message: unknown): boolean {
  return isObject(message) && typeof message.type === "string" && message.type.startsWith("LIB_")
}

// --- Checking what arrives ---

const SHA256 = /^[0-9a-f]{64}$/
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** A checked copy of a library message, or null if anything in it is wrong. Entries it can't use are dropped, not the whole list. */
export function cleanLibraryMessage(message: unknown): LibraryMessage | null {
  if (!isObject(message)) return null
  if (message.type === "LIB_CATALOG") {
    const scenes = cleanList(message.scenes, LIBRARY_LIST_MAX, cleanSharedInfo)
    return scenes && { type: "LIB_CATALOG", scenes }
  }
  if (message.type === "LIB_ROOM") {
    const scenes = cleanList(message.scenes, ROOM_LIST_MAX, cleanRoomScene)
    return scenes && { type: "LIB_ROOM", scenes }
  }
  return null
}

/** A checked copy of a scene's listing, or null. Text is cleaned like a manifest's. */
export function cleanSharedInfo(value: unknown): SharedSceneInfo | null {
  if (!isObject(value)) return null
  const { sceneHash, id, title, pack, durationMs, roles, lines, bytes, quality, modifiedAt, thumbnailSha256, licence } = value
  if (!isHash(sceneHash)) return null
  if (typeof id !== "string" || id.length > SCENE_LIMITS.maxIdLength || !SLUG.test(id)) return null
  const cleanTitle = typeof title === "string" ? oneLine(title.slice(0, 1000), SCENE_LIMITS.maxNameLength) : ""
  if (!cleanTitle) return null
  if (!isCount(durationMs) || durationMs > SCENE_LIMITS.maxDurationMs) return null
  if (!isCount(roles) || roles > SCENE_LIMITS.maxRoles || !isCount(lines) || lines > SCENE_LIMITS.maxClips) return null
  if (!isCount(bytes) || bytes > SCENE_LIMITS.maxTotalBytes + 1024 * 1024) return null
  const info: SharedSceneInfo = { sceneHash, id, title: cleanTitle, durationMs, roles, lines, bytes }
  const cleanPack = typeof pack === "string" ? oneLine(pack.slice(0, 1000), SCENE_LIMITS.maxNameLength) : ""
  if (cleanPack) info.pack = cleanPack
  if (typeof quality === "string" && (VIDEO_QUALITY_IDS as readonly string[]).includes(quality)) info.quality = quality as VideoQualityId
  const date = parseModifiedAt(modifiedAt)
  if (date) info.modifiedAt = date
  if (isHash(thumbnailSha256)) info.thumbnailSha256 = thumbnailSha256
  if (isLicenceId(licence)) info.licence = licence
  return info
}

function cleanRoomScene(value: unknown): RoomScene | null {
  const info = cleanSharedInfo(value)
  if (!info || !isObject(value)) return null
  const { owners } = value
  if (!Array.isArray(owners) || owners.length === 0 || owners.length > OWNERS_MAX || !owners.every(isToken)) return null
  return { ...info, owners: [...new Set(owners)] }
}

function cleanList<T extends SharedSceneInfo>(value: unknown, max: number, clean: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of value) {
    const info = clean(item)
    if (!info || seen.has(info.sceneHash)) continue
    seen.add(info.sceneHash)
    out.push(info)
  }
  return out
}

function isHash(value: unknown): value is string {
  return typeof value === "string" && SHA256.test(value)
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// --- A library, as the room sees it ---

/** What a player's library (the host's too) gives the room. */
export interface LibraryPort {
  /** Every scene in it, catalog-level. */
  catalog(): SharedSceneInfo[]
  /** Every file a kept scene is made of, its manifest (under its scene hash) first. Undefined if it isn't kept. */
  filesOf(sceneHash: string): string[] | undefined
  /** A file, or a manifest by its scene hash. */
  readFile(sha256: string): Promise<Uint8Array | undefined>
  /** Called whenever the library changes. */
  subscribe(listener: () => void): () => void
  has(sceneHash: string): boolean
  hasFile(sha256: string): boolean
  /** Files it has: fetched from here first, for free. */
  source: FileSource
  /** Keeps one file of a scene still arriving, pinned. */
  keepFile(sha256: string, bytes: Uint8Array): Promise<void>
  /** Holds files so nothing frees them until unpinned. */
  pin(sha256s: readonly string[]): void
  unpin(sha256s: readonly string[]): Promise<void>
  add(pkg: ScenePackage, options: { via: "shared"; replace: readonly string[]; sharedBy: string }): Promise<unknown>
}

/** Serves the files of a library's listed scenes, and nothing else in it. */
class OwnFiles {
  private readonly library: LibraryPort
  private readonly reader: SharedFileReader

  constructor(library: LibraryPort) {
    this.library = library
    this.reader = new SharedFileReader((sha256) => library.readFile(sha256))
  }

  /** Whether a file is part of a listed scene: its manifest, picture or media. */
  lists(sha256: string): boolean {
    return this.library.catalog().some((s) => s.sceneHash === sha256 || s.thumbnailSha256 === sha256 || (this.library.filesOf(s.sceneHash)?.includes(sha256) ?? false))
  }

  /** A listed scene's file, or undefined. */
  lookup(sha256: string): Promise<Uint8Array | undefined> | undefined {
    return this.lists(sha256) ? this.reader.get(sha256) : undefined
  }
}

// --- The host's side ---

export interface LibraryShareHostOptions {
  library: LibraryPort
  send: (peerId: PeerId, message: LibraryMessage) => void
  /** The remote players who have joined and are connected now, by player id, in the order they joined, with their connections. Not the host. */
  players: () => ReadonlyMap<string, PeerId>
  /** The host's own player id, once the host has joined. */
  hostId: () => string | undefined
  /** A connection's file link, if it's open. */
  link: (peerId: PeerId) => FileLink | undefined
}

/**
 * The host's half: lists the room's scenes to everyone, lets a joined
 * player fetch any of them (passing on files only another player has), and
 * gets other players' scenes into the host's own library (`room`).
 */
export class LibraryShareHost {
  /** The other players' scenes, as the host sees them, and getting them. */
  readonly room: RoomLibrary
  private readonly options: LibraryShareHostOptions
  private readonly own: OwnFiles
  /** Each connection's library, as its player last listed it. */
  private readonly catalogs = new Map<PeerId, SharedSceneInfo[]>()
  /** Files of other players' scenes, by sha256, with the scenes they're in: learnt from manifests passed on. */
  private readonly relayed = new Map<string, Set<string>>()
  private readonly relay: SharedFileReader
  private readonly unsubscribe: () => void

  constructor(options: LibraryShareHostOptions) {
    this.options = options
    this.own = new OwnFiles(options.library)
    this.relay = new SharedFileReader((sha256) => this.fetchForRelay(sha256))
    this.room = new RoomLibrary({
      library: options.library,
      route: (scene) => {
        for (const owner of scene.owners) {
          const peerId = this.options.players().get(owner)
          const link = peerId && this.options.link(peerId)
          if (link) return link
        }
        return null
      },
    })
    this.unsubscribe = options.library.subscribe(() => this.listAll())
  }

  /** A player's library message, already checked. */
  receive(peerId: PeerId, message: LibraryMessage): void {
    if (message.type !== "LIB_CATALOG") return
    this.catalogs.set(peerId, message.scenes)
    if ([...this.options.players().values()].includes(peerId)) this.listAll()
  }

  /** Someone joined, re-joined or left: everyone's listing changes. */
  playersChanged(): void {
    this.listAll()
    this.room.refresh()
  }

  /** A connection closed: its library goes from the room, and anything coming from it waits or moves to another owner. */
  peerGone(peerId: PeerId): void {
    if (!this.catalogs.delete(peerId)) return
    this.room.interrupt()
    this.listAll()
  }

  /**
   * A file a joined player asks for, if they may have it: any file of a
   * scene the host lists, or of one another player lists (fetched from
   * them and passed on).
   */
  lookup(peerId: PeerId, sha256: string): Promise<Uint8Array | undefined> | undefined {
    if (![...this.options.players().values()].includes(peerId)) return undefined
    return this.own.lookup(sha256) ?? (this.relayOwner(sha256) ? this.relay.get(sha256) : undefined)
  }

  /** Stops listening to the library. */
  close(): void {
    this.unsubscribe()
    this.room.clear()
  }

  /** The room's scenes as one player sees them: everyone's but that player's own. */
  listing(forPlayer: string | undefined): RoomScene[] {
    const byHash = new Map<string, RoomScene>()
    const addAll = (owner: string | undefined, scenes: readonly SharedSceneInfo[]) => {
      if (!owner || owner === forPlayer) return
      for (const info of scenes) {
        const listed = byHash.get(info.sceneHash)
        if (listed) {
          if (listed.owners.length < OWNERS_MAX) listed.owners.push(owner)
        } else if (byHash.size < ROOM_LIST_MAX) byHash.set(info.sceneHash, { ...info, owners: [owner] })
      }
    }
    addAll(this.options.hostId(), this.options.library.catalog())
    for (const [playerId, peerId] of this.options.players()) addAll(playerId, this.catalogs.get(peerId) ?? [])
    return [...byHash.values()]
  }

  private listAll(): void {
    for (const [playerId, peerId] of this.options.players()) this.options.send(peerId, { type: "LIB_ROOM", scenes: this.listing(playerId) })
    this.room.setScenes(this.listing(this.options.hostId()))
  }

  /** A connection, other than the host, whose listed scenes a file belongs to: as their manifest or picture, or learnt from their manifest. */
  private relayOwner(sha256: string): PeerId | undefined {
    const scenes = this.relayed.get(sha256)
    for (const peerId of this.options.players().values()) {
      const listed = this.catalogs.get(peerId)
      if (listed?.some((s) => s.sceneHash === sha256 || s.thumbnailSha256 === sha256 || (scenes?.has(s.sceneHash) ?? false))) return peerId
    }
    return undefined
  }

  private async fetchForRelay(sha256: string): Promise<Uint8Array | undefined> {
    const owner = this.relayOwner(sha256)
    const link = owner && this.options.link(owner)
    if (!owner || !link) return undefined
    const listed = this.catalogs.get(owner)?.find((s) => s.sceneHash === sha256 || s.thumbnailSha256 === sha256)
    const maxBytes = listed?.sceneHash === sha256 ? MANIFEST_MAX_BYTES : listed ? THUMBNAIL.maxBytes : SCENE_LIMITS.maxTotalBytes
    const bytes = await link.request(sha256, { maxBytes })
    if (listed?.sceneHash === sha256) {
      // A manifest says which files its scene is made of: those may be passed on too.
      try {
        for (const file of sceneFiles(parseManifest(bytes))) {
          const scenes = this.relayed.get(file.sha256) ?? new Set<string>()
          scenes.add(sha256)
          this.relayed.set(file.sha256, scenes)
        }
      } catch {
        // Not a manifest after all: passed on as it is, and the player's own check refuses it.
      }
    }
    return bytes
  }
}

// --- A player's side ---

export interface PlayerLibraryShareOptions {
  library: LibraryPort
}

/**
 * A player's half. Lives as long as the player's tab is in one room,
 * across re-joins (`useFileLink` again with the new link), so scenes being
 * got carry on after a drop. Lists this player's library to the host,
 * serves the host its files, and gets the room's scenes (`room`).
 */
export class PlayerLibraryShare {
  readonly room: RoomLibrary
  private readonly library: LibraryPort
  private readonly own: OwnFiles
  private link: FileLink | null = null
  private send: ((message: LibraryMessage) => void) | null = null
  private readonly unsubscribe: () => void

  constructor(options: PlayerLibraryShareOptions) {
    this.library = options.library
    this.own = new OwnFiles(options.library)
    // Everything comes through the host: its own scenes, and other players' passed on.
    this.room = new RoomLibrary({ library: options.library, route: () => this.link })
    this.unsubscribe = options.library.subscribe(() => this.listOwn())
  }

  /** The host's file link once it's open, and how to message the host. Lists this library, and anything queued carries on. */
  useFileLink(link: FileLink, send: (message: LibraryMessage) => void): void {
    this.link = link
    this.send = send
    link.onClose(() => {
      if (this.link !== link) return
      this.link = null
      this.send = null
      // The scene coming in waits in the queue for the next link.
      this.room.interrupt()
    })
    this.listOwn()
    this.room.refresh()
  }

  /** A message from the host, already checked. */
  handle(message: LibraryMessage): void {
    if (message.type === "LIB_ROOM") this.room.setScenes(message.scenes)
  }

  /** A file the host asks for: any file of a scene this player lists. */
  serve: FileLookup = (sha256) => (this.link ? this.own.lookup(sha256) : undefined)

  /** Leaving the room: stops everything, keeping what's in. */
  detach(): void {
    this.unsubscribe()
    this.link = null
    this.send = null
    this.room.clear()
  }

  private listOwn(): void {
    this.send?.({ type: "LIB_CATALOG", scenes: this.library.catalog().slice(0, LIBRARY_LIST_MAX) })
  }
}

// --- Getting the room's scenes, host or player ---

/** Where getting one scene is at. Scenes not listed are neither queued nor failed (or are in the library already). */
export type GetState = { state: "queued" } | { state: "getting"; received: number; total: number } | { state: "failed"; reason: string }

export interface RoomLibraryView {
  /** Everyone else's scenes, or null until the room has listed them. */
  scenes: readonly RoomScene[] | null
  /** Scenes being got, by scene hash, in the order asked for. Gone once in the library. */
  gets: Readonly<Record<string, GetState>>
}

export interface RoomLibraryOptions {
  library: LibraryPort
  /** Where a listed scene's files come from right now, or null while there's nowhere (it waits). */
  route: (scene: RoomScene) => FileSource | null
}

/**
 * The other players' scenes, as one player (or the host) sees them, and
 * getting them into this library, one at a time in the order asked. Files
 * already here are never fetched, and each file is kept as it arrives, so
 * a drop only loses the file on its way.
 */
export class RoomLibrary {
  private readonly library: LibraryPort
  private readonly route: (scene: RoomScene) => FileSource | null
  private view: RoomLibraryView = { scenes: null, gets: {} }
  private readonly listeners = new Set<() => void>()
  private names: ReadonlyMap<string, string> = new Map()
  /** Each queued scene's listing, and the other versions it replaces (the player's choice). */
  private readonly queue = new Map<string, { scene: RoomScene; replace: readonly string[] }>()
  private running: { sceneHash: string; canceller: Canceller } | null = null
  /** Files kept for scenes still arriving, so a drop doesn't lose them. */
  private readonly partial = new Set<string>()
  private readonly thumbnails = new Map<string, Promise<Uint8Array>>()

  constructor(options: RoomLibraryOptions) {
    this.library = options.library
    this.route = options.route
  }

  getView(): RoomLibraryView {
    return this.view
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Players' names by id, for what a scene's library record says it came from. */
  setNames(names: ReadonlyMap<string, string>): void {
    this.names = names
  }

  /** The room's latest listing. Queued scenes no one has any more fail. */
  setScenes(scenes: readonly RoomScene[] | null): void {
    const listed = new Map((scenes ?? []).map((s) => [s.sceneHash, s]))
    const gets = { ...this.view.gets }
    for (const [hash, item] of this.queue) {
      const now = listed.get(hash)
      if (now) item.scene = now
      else if (this.running?.sceneHash !== hash) {
        this.queue.delete(hash)
        gets[hash] = { state: "failed", reason: "No one in the room has it now" }
      }
    }
    this.set({ scenes, gets })
    this.pump()
  }

  /** Where files come from changed (a link opened, or someone joined): anything waiting tries again. */
  refresh(): void {
    this.pump()
  }

  /** A link closed: the scene coming in goes back to waiting its turn, and pictures are fetched afresh. */
  interrupt(): void {
    this.thumbnails.clear()
    this.running?.canceller.abort()
  }

  /**
   * Gets listed scenes into the library, one at a time, in order. `replace`
   * names, for a scene that's another version of ones here, the versions it
   * replaces (none keeps both). Scenes already here or already queued are
   * skipped.
   */
  get(scenes: readonly RoomScene[], replace: ReadonlyMap<string, readonly string[]> = new Map()): void {
    const gets = { ...this.view.gets }
    for (const scene of scenes) {
      if (this.library.has(scene.sceneHash) || this.queue.has(scene.sceneHash)) continue
      this.queue.set(scene.sceneHash, { scene, replace: replace.get(scene.sceneHash) ?? [] })
      gets[scene.sceneHash] = { state: "queued" }
    }
    this.set({ gets })
    this.pump()
  }

  /** Stops getting everything not yet in. What came is kept. */
  stop(): void {
    this.queue.clear()
    this.running?.canceller.abort()
    void this.library.unpin([...this.partial])
    this.partial.clear()
    const gets: Record<string, GetState> = {}
    for (const [hash, g] of Object.entries(this.view.gets)) if (g.state === "failed") gets[hash] = g
    this.set({ gets })
  }

  /** Leaving the room: stops everything, keeping what's in, and forgets the listing. */
  clear(): void {
    this.stop()
    this.thumbnails.clear()
    this.set({ scenes: null, gets: {} })
  }

  /** A listed scene's thumbnail, from this library if it has it, else from whoever has the scene. */
  thumbnail(sha256: string): Promise<Uint8Array> {
    let found = this.thumbnails.get(sha256)
    if (!found) {
      const scene = this.view.scenes?.find((s) => s.thumbnailSha256 === sha256)
      const remote: FileSource = (scene && this.route(scene)) ?? { request: () => Promise.reject(new Error("Not connected")) }
      found = fallbackSource(this.library.source, remote).request(sha256, { maxBytes: THUMBNAIL.maxBytes })
      found.catch(() => this.thumbnails.delete(sha256))
      this.thumbnails.set(sha256, found)
    }
    return found
  }

  // --- Inside ---

  /** Works through the queue, one scene at a time: the first one with somewhere to come from. */
  private pump(): void {
    if (this.running) return
    for (const item of this.queue.values()) {
      const source = this.route(item.scene)
      if (!source) continue
      this.start(item, source)
      return
    }
  }

  private start(item: { scene: RoomScene; replace: readonly string[] }, source: FileSource): void {
    const { scene, replace } = item
    const canceller = new Canceller()
    this.running = { sceneHash: scene.sceneHash, canceller }
    this.setGet(scene.sceneHash, { state: "getting", received: 0, total: scene.bytes })
    void this.fetchScene(scene, replace, source, canceller.signal)
      .then(
        () => {
          this.queue.delete(scene.sceneHash)
          this.setGet(scene.sceneHash, null)
        },
        (error: unknown) => {
          if (canceller.signal.aborted || isAbortError(error)) {
            // Dropped (waits for the next link) or stopped (no longer queued).
            if (this.queue.has(scene.sceneHash)) this.setGet(scene.sceneHash, { state: "queued" })
            return
          }
          this.queue.delete(scene.sceneHash)
          this.setGet(scene.sceneHash, { state: "failed", reason: error instanceof Error ? error.message : String(error) })
        },
      )
      .finally(() => {
        if (this.running?.canceller === canceller) this.running = null
        this.pump()
      })
  }

  private async fetchScene(scene: RoomScene, replace: readonly string[], source: FileSource, signal: AbortSignalLike): Promise<void> {
    if (this.library.has(scene.sceneHash)) return
    // Each file is kept (pinned) as it arrives, so a drop only loses the file on its way.
    const keeping: FileSource = {
      request: async (sha256, options) => {
        const bytes = await source.request(sha256, options)
        if (sha256 !== scene.sceneHash && !this.partial.has(sha256)) {
          await this.library.keepFile(sha256, bytes)
          this.partial.add(sha256)
        }
        return bytes
      },
    }
    const fetcher = new SceneFetcher(new SceneCache())
    const pkg = await fetcher.fetch(scene.sceneHash, fallbackSource(this.library.source, keeping), {
      signal,
      onProgress: ({ received, total }) => this.setGet(scene.sceneHash, { state: "getting", received, total }),
    })
    if (signal.aborted) throw abortError()
    // The listing said which scene this is, and any version choice was made on it.
    if (pkg.manifest.id !== scene.id) throw new Error("It isn't the scene that was listed")
    const files = sceneFiles(pkg.manifest).map((f) => f.sha256)
    const held = files.filter((h) => !this.partial.has(h))
    this.library.pin(held)
    try {
      await this.library.add(pkg, { via: "shared", replace, sharedBy: this.names.get(scene.owners[0]) ?? "Someone in the room" })
    } finally {
      await this.library.unpin(held)
    }
    // In: its record keeps its files now.
    const own = files.filter((h) => this.partial.has(h))
    for (const h of own) this.partial.delete(h)
    await this.library.unpin(own)
  }

  private setGet(sceneHash: string, state: GetState | null): void {
    const gets = { ...this.view.gets }
    if (state) gets[sceneHash] = state
    else delete gets[sceneHash]
    this.set({ gets })
  }

  private set(change: Partial<RoomLibraryView>): void {
    this.view = { ...this.view, ...change }
    for (const listener of this.listeners) listener()
  }
}

/**
 * Keeps files read from storage for a short while, and shares one read
 * between players asking for the same file at once, so sharing with a room
 * reads each file about once and never holds the whole library.
 */
export class SharedFileReader {
  private readonly read: (sha256: string) => Promise<Uint8Array | undefined>
  private readonly keepMs: number
  private readonly maxBytes: number
  private readonly kept = new Map<string, { bytes: Promise<Uint8Array | undefined>; size: number; until: number }>()
  private readonly now: () => number

  constructor(read: (sha256: string) => Promise<Uint8Array | undefined>, options: { keepMs?: number; maxBytes?: number; now?: () => number } = {}) {
    this.read = read
    this.keepMs = options.keepMs ?? 20_000
    this.maxBytes = options.maxBytes ?? 256 * 1024 * 1024
    this.now = options.now ?? Date.now
  }

  get(sha256: string): Promise<Uint8Array | undefined> {
    this.prune()
    const hit = this.kept.get(sha256)
    if (hit) {
      hit.until = this.now() + this.keepMs
      return hit.bytes
    }
    const bytes = this.read(sha256)
    const entry = { bytes, size: 0, until: this.now() + this.keepMs }
    this.kept.set(sha256, entry)
    bytes.then(
      (b) => {
        entry.size = b?.length ?? 0
        this.prune()
      },
      () => this.kept.delete(sha256),
    )
    return bytes
  }

  private prune(): void {
    const now = this.now()
    for (const [sha256, entry] of this.kept) if (entry.until < now) this.kept.delete(sha256)
    let total = [...this.kept.values()].reduce((sum, e) => sum + e.size, 0)
    // Oldest first, until it fits.
    for (const [sha256, entry] of [...this.kept].sort((a, b) => a[1].until - b[1].until)) {
      if (total <= this.maxBytes) break
      total -= entry.size
      this.kept.delete(sha256)
    }
  }
}

// --- Plugging in a SceneLibrary ---

/** A SceneLibrary, as the room sees it. `quality` reads a scene's video quality as it comes in. */
export function libraryPort(library: SceneLibrary, quality?: (pkg: ScenePackage) => Promise<VideoQualityId | null>): LibraryPort {
  // Made again only when the library's list changes (it's a new array then).
  let listed: readonly LibraryScene[] | null = null
  let catalog: SharedSceneInfo[] = []
  return {
    catalog: () => {
      const scenes = library.getScenes()
      if (scenes !== listed) {
        listed = scenes
        catalog = scenes.map(sharedInfoOf)
      }
      return catalog
    },
    filesOf: (sceneHash) => {
      const scene = library.get(sceneHash)
      return scene && [sceneHash, ...sceneFiles(scene.manifest).map((f) => f.sha256)]
    },
    readFile: (sha256) => library.readFile(sha256),
    subscribe: (listener) => library.subscribe(listener),
    has: (sceneHash) => library.has(sceneHash),
    hasFile: (sha256) => library.hasFile(sha256),
    source: library.source,
    keepFile: (sha256, bytes) => library.keepFile(sha256, bytes),
    pin: (sha256s) => library.pin(sha256s),
    unpin: (sha256s) => library.unpin(sha256s),
    add: async (pkg, options) => library.add(pkg, { ...options, quality: quality ? await quality(pkg).catch(() => null) : null }),
  }
}
