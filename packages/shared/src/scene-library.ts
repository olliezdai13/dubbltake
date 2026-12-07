/**
 * A player's own scene library: every custom scene they've uploaded, been
 * shared or kept, saved in their browser so it's still there next visit. This
 * is the logic; where the bytes live is a LibraryStorage (the web app's OPFS
 * and IndexedDB, or memory here and in tests), so it stays environment-agnostic
 * like the rest of this package.
 *
 * A scene is kept as it is: its manifest's exact bytes, and each file by
 * SHA-256, once, however many scenes use it. So nothing is ever re-encoded, a
 * scene's hash never changes, and scenes that share files share storage.
 *
 * Writes go files first, then the scene's record, so a crash can't leave a
 * scene half there: a file no record names is swept when the library opens, and
 * a record whose files have gone (the browser cleared them) is dropped.
 */

import { abortError, type AbortSignalLike } from "./abort.js"
import { describeSelectedScene } from "./game-state.js"
import type { FileSource } from "./file-source.js"
import { parseSceneManifest, sceneFiles, type SceneManifest } from "./scene.js"
import { openScenePackage, type ScenePackage } from "./scene-package.js"
import { strFromU8 } from "fflate"
import { VIDEO_QUALITY_IDS, type VideoQualityId } from "./video-quality.js"

/** Bumped when records gain something an older version can't read. Older records are read with defaults. */
export const LIBRARY_SCHEMA = 1

/** How a scene came into this library. Only for showing; nothing works differently because of it. */
export type LibraryVia = "upload" | "shared" | "kept"

/** What's stored for each scene, besides its files. */
export interface LibraryRecord {
  schema: number
  sceneHash: string
  /** The manifest exactly as it came: everything the library lists is read from it. */
  manifestBytes: Uint8Array
  /** When this scene entered this library, as an ISO date and time. Not part of the scene. */
  addedAt: string
  via: LibraryVia
  /** The video's quality, read when the scene came in. Absent if it couldn't be. */
  quality?: VideoQualityId
  /** Who shared it, for via "shared". */
  sharedBy?: string
}

/** One scene in the library, as the app sees it. */
export interface LibraryScene {
  sceneHash: string
  manifest: SceneManifest
  manifestBytes: Uint8Array
  addedAt: string
  via: LibraryVia
  quality: VideoQualityId | null
  sharedBy: string | null
  /** The manifest and every file: what sending it costs. */
  bytes: number
  /** Roles with at least one line. */
  roles: number
  lines: number
}

/** Where the library keeps its bytes. Every method may throw LibraryFullError when out of space. */
export interface LibraryStorage {
  readonly kind: "opfs" | "indexeddb" | "memory"
  listRecords(): Promise<LibraryRecord[]>
  putRecord(record: LibraryRecord): Promise<void>
  deleteRecord(sceneHash: string): Promise<void>
  /** Every file kept, by sha256. */
  listFiles(): Promise<string[]>
  readFile(sha256: string): Promise<Uint8Array | undefined>
  /** Part of a file, for reading a big one in pieces. */
  readFileRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined>
  writeFile(sha256: string, bytes: Uint8Array): Promise<void>
  deleteFile(sha256: string): Promise<void>
}

/** The browser said there's no room. */
export class LibraryFullError extends Error {
  constructor() {
    super("Your browser is out of space for scenes")
    this.name = "LibraryFullError"
  }
}

export function isLibraryFull(error: unknown): boolean {
  return error instanceof Error && (error.name === "LibraryFullError" || error.name === "QuotaExceededError")
}

// --- Duplicates and versions ---

/** What an incoming scene is to this library: already here, new, or another version of scenes already here (same id). */
export type ImportPlan = { kind: "duplicate" } | { kind: "new" } | { kind: "version"; others: LibraryScene[] }

export function planImport(scenes: readonly LibraryScene[], incoming: { sceneHash: string; id: string }): ImportPlan {
  if (scenes.some((s) => s.sceneHash === incoming.sceneHash)) return { kind: "duplicate" }
  const others = scenes.filter((s) => s.manifest.id === incoming.id)
  return others.length > 0 ? { kind: "version", others } : { kind: "new" }
}

/** What to do with another version of a scene already here. */
export type VersionChoice = "replace" | "keep-both" | "skip"

/** -1 if `a` is older, 1 if newer, 0 if the same or either is unknown. */
export function compareModified(a: string | undefined, b: string | undefined): number {
  const ta = a ? Date.parse(a) : NaN
  const tb = b ? Date.parse(b) : NaN
  if (Number.isNaN(ta) || Number.isNaN(tb) || ta === tb) return 0
  return ta < tb ? -1 : 1
}

// --- The library ---

export interface SceneLibraryOptions {
  now?: () => Date
}

export interface AddOptions {
  via: LibraryVia
  /** Scenes this one replaces (other versions): removed once it's in, its first date added kept. */
  replace?: readonly string[]
  quality?: VideoQualityId | null
  sharedBy?: string
}

/** What opening the library found and fixed. */
export interface OpenReport {
  /** Scenes dropped because their files were gone (the browser cleared them) or their record couldn't be read. */
  cleared: number
}

/** Reading a big file in pieces this size keeps memory small. */
export const LIBRARY_PIECE_BYTES = 1024 * 1024

export class SceneLibrary {
  readonly storage: LibraryStorage
  private readonly now: () => Date
  private scenes: LibraryScene[] = []
  /** How many kept scenes use each file. */
  private refs = new Map<string, number>()
  /** Files kept on their own, for a scene still arriving: never swept or freed until it's in or given up. */
  private readonly pinned = new Map<string, number>()
  /** Files in storage, as far as this library knows. */
  private files = new Set<string>()
  private readonly listeners = new Set<() => void>()
  /** Changes, one at a time, so two can't free each other's files. */
  private queue: Promise<unknown> = Promise.resolve()
  private report: OpenReport = { cleared: 0 }

  private constructor(storage: LibraryStorage, options: SceneLibraryOptions) {
    this.storage = storage
    this.now = options.now ?? (() => new Date())
  }

  /** Opens the library: reads every record, drops those whose files are gone, and sweeps files nothing uses. */
  static async open(storage: LibraryStorage, options: SceneLibraryOptions = {}): Promise<SceneLibrary> {
    const library = new SceneLibrary(storage, options)
    library.report = await library.load(true)
    return library
  }

  /** What opening found. */
  get opened(): OpenReport {
    return this.report
  }

  /** Every scene, the most recently added first. */
  getScenes(): readonly LibraryScene[] {
    return this.scenes
  }

  get(sceneHash: string): LibraryScene | undefined {
    return this.scenes.find((s) => s.sceneHash === sceneHash)
  }

  has(sceneHash: string): boolean {
    return this.get(sceneHash) !== undefined
  }

  hasFile(sha256: string): boolean {
    return this.files.has(sha256)
  }

  /** How many scenes, and the bytes they take: each file once, plus manifests. */
  usage(): { scenes: number; bytes: number } {
    const sizes = new Map<string, number>()
    let bytes = 0
    for (const scene of this.scenes) {
      bytes += scene.manifestBytes.length
      for (const f of sceneFiles(scene.manifest)) sizes.set(f.sha256, f.bytes)
    }
    for (const size of sizes.values()) bytes += size
    return { scenes: this.scenes.length, bytes }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Reads the index again, say after another tab changed it. */
  reload(): Promise<void> {
    return this.serial(async () => {
      await this.load(false)
    })
  }

  /**
   * Keeps a scene (already checked: a ScenePackage always is). Files
   * already here aren't written again. With `replace`, those versions go
   * once it's in, and it keeps the earliest of their dates added. Resolves
   * with the scene; if it's here already, with that one, unchanged.
   * Rejects with LibraryFullError if it doesn't fit, having taken back
   * whatever it wrote.
   */
  add(pkg: ScenePackage, options: AddOptions): Promise<LibraryScene> {
    return this.serial(async () => {
      const existing = this.get(pkg.sceneHash)
      if (existing) {
        if (options.replace?.length) await this.removeNow(options.replace.filter((h) => h !== pkg.sceneHash))
        return existing
      }
      const missing = sceneFiles(pkg.manifest).find((f) => !pkg.files.has(f.sha256))
      if (missing) throw new Error(`${missing.file} is missing from this scene`)
      const written: string[] = []
      try {
        for (const file of sceneFiles(pkg.manifest)) {
          if (this.files.has(file.sha256)) continue
          await this.storage.writeFile(file.sha256, pkg.files.get(file.sha256)!)
          this.files.add(file.sha256)
          written.push(file.sha256)
        }
        const replaced = (options.replace ?? []).map((h) => this.get(h)).filter((s): s is LibraryScene => s !== undefined)
        const addedAt = [this.now().toISOString(), ...replaced.map((s) => s.addedAt)].sort()[0]
        const record: LibraryRecord = {
          schema: LIBRARY_SCHEMA,
          sceneHash: pkg.sceneHash,
          manifestBytes: pkg.manifestBytes,
          addedAt,
          via: options.via,
          ...(options.quality && { quality: options.quality }),
          ...(options.sharedBy && { sharedBy: options.sharedBy }),
        }
        await this.storage.putRecord(record)
        const scene = toScene(record, pkg.manifest)
        this.scenes = sortScenes([...this.scenes, scene])
        this.count(scene, 1)
        if (replaced.length > 0) await this.removeNow(replaced.map((s) => s.sceneHash))
        else this.emit()
        return scene
      } catch (error) {
        for (const sha256 of written) {
          if (this.refs.has(sha256) || this.pinned.has(sha256)) continue
          await this.storage.deleteFile(sha256).catch(() => {})
          this.files.delete(sha256)
        }
        throw error
      }
    })
  }

  /** Takes scenes out, and frees each of their files no other kept scene uses. */
  remove(sceneHashes: readonly string[]): Promise<void> {
    return this.serial(() => this.removeNow(sceneHashes))
  }

  /**
   * Keeps one file on its own, for a scene that's still arriving, so a
   * dropped connection only loses what hadn't come yet. Pinned until
   * `unpin`: once the scene is in, its record keeps the file instead.
   */
  keepFile(sha256: string, bytes: Uint8Array): Promise<void> {
    this.pin([sha256])
    return this.serial(async () => {
      if (this.files.has(sha256)) return
      await this.storage.writeFile(sha256, bytes)
      this.files.add(sha256)
    })
  }

  pin(sha256s: readonly string[]): void {
    for (const sha256 of sha256s) this.pinned.set(sha256, (this.pinned.get(sha256) ?? 0) + 1)
  }

  /** Lets go of pinned files. Any no scene uses are freed. */
  unpin(sha256s: readonly string[]): Promise<void> {
    const free: string[] = []
    for (const sha256 of sha256s) {
      const n = (this.pinned.get(sha256) ?? 0) - 1
      if (n > 0) this.pinned.set(sha256, n)
      else {
        this.pinned.delete(sha256)
        free.push(sha256)
      }
    }
    return this.serial(() => this.freeUnused(free))
  }

  /** A scene's manifest bytes (by scene hash) or one of its files (by sha256), if it's here. */
  async readFile(sha256: string): Promise<Uint8Array | undefined> {
    const scene = this.get(sha256)
    if (scene) return scene.manifestBytes
    if (!this.files.has(sha256)) return undefined
    return this.storage.readFile(sha256)
  }

  /** A file in pieces of at most LIBRARY_PIECE_BYTES, for streaming it somewhere without holding it all. */
  async *readPieces(sha256: string, bytes: number, signal?: AbortSignalLike): AsyncGenerator<Uint8Array> {
    for (let offset = 0; offset < bytes; offset += LIBRARY_PIECE_BYTES) {
      if (signal?.aborted) throw abortError()
      const piece = await this.storage.readFileRange(sha256, offset, Math.min(LIBRARY_PIECE_BYTES, bytes - offset))
      if (!piece) throw new Error("A file of this scene is missing from your browser's storage")
      yield piece
    }
  }

  /** A kept scene in full, every file checked against its hash. Rejects if a file is missing or damaged. */
  async loadPackage(sceneHash: string): Promise<ScenePackage> {
    const scene = this.get(sceneHash)
    if (!scene) throw new Error("That scene isn't in your scenes any more")
    const files = new Map<string, Uint8Array>()
    for (const f of sceneFiles(scene.manifest)) {
      const bytes = await this.storage.readFile(f.sha256)
      if (bytes) files.set(f.sha256, bytes)
    }
    return openScenePackage(scene.manifestBytes, (f) => files.get(f.sha256))
  }

  /** Files from this library, for fetching a scene: anything it has costs no download. */
  readonly source: FileSource = {
    request: async (sha256, options) => {
      if (options.signal?.aborted) throw abortError()
      const bytes = await this.readFile(sha256)
      if (!bytes) throw new Error("Not in the library")
      if (bytes.length > options.maxBytes) throw new Error("Larger than asked for")
      options.onProgress?.({ received: bytes.length, total: bytes.length })
      return bytes
    },
  }

  // --- Inside ---

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work)
    this.queue = run.catch(() => {})
    return run
  }

  private async load(sweep: boolean): Promise<OpenReport> {
    const [records, stored] = await Promise.all([this.storage.listRecords(), this.storage.listFiles()])
    const files = new Set(stored)
    const scenes: LibraryScene[] = []
    let cleared = 0
    for (const record of records) {
      const manifest = readManifest(record.manifestBytes)
      const complete = manifest && sceneFiles(manifest).every((f) => files.has(f.sha256))
      if (!manifest || !complete) {
        cleared += 1
        if (sweep) await this.storage.deleteRecord(record.sceneHash).catch(() => {})
        continue
      }
      scenes.push(toScene(record, manifest))
    }
    this.scenes = sortScenes(scenes)
    this.files = files
    this.refs = new Map()
    for (const scene of this.scenes) this.count(scene, 1)
    if (sweep) await this.freeUnused([...files])
    this.emit()
    return { cleared }
  }

  private async removeNow(sceneHashes: readonly string[]): Promise<void> {
    const gone = this.scenes.filter((s) => sceneHashes.includes(s.sceneHash))
    if (gone.length === 0) return
    for (const scene of gone) {
      await this.storage.deleteRecord(scene.sceneHash)
      this.scenes = this.scenes.filter((s) => s !== scene)
      this.count(scene, -1)
    }
    this.emit()
    await this.freeUnused(gone.flatMap((s) => sceneFiles(s.manifest).map((f) => f.sha256)))
  }

  /** Deletes those of these files no scene uses and nothing has pinned. */
  private async freeUnused(sha256s: readonly string[]): Promise<void> {
    for (const sha256 of new Set(sha256s)) {
      if (this.refs.has(sha256) || this.pinned.has(sha256) || !this.files.has(sha256)) continue
      this.files.delete(sha256)
      await this.storage.deleteFile(sha256).catch(() => {})
    }
  }

  private count(scene: LibraryScene, by: 1 | -1): void {
    for (const f of new Set(sceneFiles(scene.manifest).map((m) => m.sha256))) {
      const n = (this.refs.get(f) ?? 0) + by
      if (n > 0) this.refs.set(f, n)
      else this.refs.delete(f)
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

function readManifest(bytes: Uint8Array): SceneManifest | null {
  try {
    return parseSceneManifest(JSON.parse(strFromU8(bytes)))
  } catch {
    return null
  }
}

function toScene(record: LibraryRecord, manifest: SceneManifest): LibraryScene {
  const { roles } = describeSelectedScene(record.sceneHash, manifest)
  const quality = record.quality && VIDEO_QUALITY_IDS.includes(record.quality) ? record.quality : null
  return {
    sceneHash: record.sceneHash,
    manifest,
    manifestBytes: record.manifestBytes,
    addedAt: record.addedAt,
    via: record.via === "shared" || record.via === "kept" ? record.via : "upload",
    quality,
    sharedBy: record.sharedBy ?? null,
    bytes: record.manifestBytes.length + sceneFiles(manifest).reduce((sum, f) => sum + f.bytes, 0),
    roles: roles.length,
    lines: roles.reduce((sum, r) => sum + r.clipIds.length, 0),
  }
}

/** Most recently added first. */
function sortScenes(scenes: LibraryScene[]): LibraryScene[] {
  return [...scenes].sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0))
}

// --- In memory ---

/** A LibraryStorage in memory: for tests, and for browsers that can't store anything (the library lasts the visit). */
export class MemoryLibraryStorage implements LibraryStorage {
  /** "memory", unless a mock pretends to be a browser's storage. */
  readonly kind: LibraryStorage["kind"]
  readonly records = new Map<string, LibraryRecord>()
  readonly files = new Map<string, Uint8Array>()
  /** For tests: the most bytes it takes before saying it's full. */
  quota = Infinity

  constructor(kind: LibraryStorage["kind"] = "memory") {
    this.kind = kind
  }

  async listRecords(): Promise<LibraryRecord[]> {
    return [...this.records.values()]
  }
  async putRecord(record: LibraryRecord): Promise<void> {
    this.records.set(record.sceneHash, record)
  }
  async deleteRecord(sceneHash: string): Promise<void> {
    this.records.delete(sceneHash)
  }
  async listFiles(): Promise<string[]> {
    return [...this.files.keys()]
  }
  async readFile(sha256: string): Promise<Uint8Array | undefined> {
    return this.files.get(sha256)
  }
  async readFileRange(sha256: string, offset: number, length: number): Promise<Uint8Array | undefined> {
    return this.files.get(sha256)?.subarray(offset, offset + length)
  }
  async writeFile(sha256: string, bytes: Uint8Array): Promise<void> {
    const used = [...this.files.values()].reduce((sum, f) => sum + f.length, 0)
    if (used + bytes.length > this.quota) throw new LibraryFullError()
    this.files.set(sha256, bytes)
  }
  async deleteFile(sha256: string): Promise<void> {
    this.files.delete(sha256)
  }
}
