/**
 * Getting a scene from a peer, by its scene hash.
 *
 * SceneCache holds every file this peer has, by sha256 (manifests under their
 * scene hash), so a scene that shares media with one already here, or a scene
 * the host switches back to, costs only what's missing. In memory for now; it
 * lasts as long as the page.
 *
 * SceneFetcher asks a FileSource for the manifest, then the thumbnail (small,
 * and wanted first, so the lobby can show it), then the media, only ever what
 * the cache lacks. The source is chosen per fetch: the host's file link for the
 * host's own scenes, the scenes host first for starter ones. A file already on
 * its way is never asked for twice, even when the host switches scenes
 * mid-download or two scenes share it.
 *
 * A fetch can be cancelled (its signal), say when the host removes the scene.
 * Each file's download stops once no fetch still wants it, so a file two scenes
 * share keeps coming for the one still chosen.
 */

import { strFromU8 } from "fflate"
import { abortError, Canceller, onAbort, type AbortSignalLike } from "./abort.js"
import type { FileSource } from "./file-source.js"
import type { TransferProgress } from "./file-transfer.js"
import { MEDIA_KEYS, parseSceneManifest, type SceneManifest } from "./scene.js"
import { openScenePackage, type ScenePackage } from "./scene-package.js"

/** Manifests are a few KB; this caps what a peer can make us buffer for one. */
export const MANIFEST_MAX_BYTES = 1024 * 1024

export class SceneCache {
  private readonly files = new Map<string, Uint8Array>()
  private readonly scenes = new Map<string, ScenePackage>()

  /** A file on its own, already checked against its hash: say, a manifest fetched before its media. */
  addFile(sha256: string, bytes: Uint8Array): void {
    this.files.set(sha256, bytes)
  }

  add(pkg: ScenePackage): void {
    this.scenes.set(pkg.sceneHash, pkg)
    this.files.set(pkg.sceneHash, pkg.manifestBytes)
    for (const [sha256, bytes] of pkg.files) this.files.set(sha256, bytes)
  }

  /** Any file by sha256, including a manifest by its scene hash. For serving files to peers. */
  getFile(sha256: string): Uint8Array | undefined {
    return this.files.get(sha256)
  }

  getScene(sceneHash: string): ScenePackage | undefined {
    return this.scenes.get(sceneHash)
  }
}

interface InFlight {
  promise: Promise<Uint8Array>
  received: number
  readonly listeners: Set<() => void>
  /** Fetches still waiting for it. At zero, the download is cancelled. */
  waiting: number
  readonly canceller: Canceller
}

export interface SceneFetchOptions {
  onProgress?: (progress: TransferProgress) => void
  /** The checked manifest, as soon as it's here, before anything else. */
  onManifest?: (manifest: SceneManifest) => void
  /** The thumbnail, as soon as it's here, before the media. Not called for a version 2 scene, which has none. */
  onThumbnail?: (bytes: Uint8Array) => void
  signal?: AbortSignalLike
}

export class SceneFetcher {
  private readonly cache: SceneCache
  /** Files being received right now, by sha256. */
  private readonly inFlight = new Map<string, InFlight>()

  constructor(cache: SceneCache) {
    this.cache = cache
  }

  /**
   * Just a scene's manifest: who's in it, its lines, its rights. A few KB,
   * so enough to list a scene before anyone has its media. Kept in the
   * cache, so fetching the whole scene later doesn't ask for it again.
   */
  async getManifest(sceneHash: string, source: FileSource, signal?: AbortSignalLike): Promise<SceneManifest> {
    const cached = this.cache.getScene(sceneHash)
    if (cached) return cached.manifest
    const bytes = await this.getFile(sceneHash, MANIFEST_MAX_BYTES, source, signal)
    const manifest = parseManifest(bytes)
    this.cache.addFile(sceneHash, bytes)
    return manifest
  }

  /**
   * Resolves with the checked scene, and adds it to the cache. Progress
   * counts media bytes, including ones already cached. Cancelling rejects
   * with an AbortError.
   */
  async fetch(sceneHash: string, source: FileSource, { onProgress, onManifest, onThumbnail, signal }: SceneFetchOptions = {}): Promise<ScenePackage> {
    const cached = this.cache.getScene(sceneHash)
    if (cached) return cached

    const manifestBytes = await this.getFile(sceneHash, MANIFEST_MAX_BYTES, source, signal)
    // Parse before asking for anything else, so a bad manifest can't make us request anything.
    const manifest = parseManifest(manifestBytes)
    onManifest?.(manifest)
    const media = MEDIA_KEYS.map((key) => manifest.media[key])

    const bytes = new Map<string, Uint8Array>()
    const { thumbnail } = manifest
    if (thumbnail) {
      const thumb = await this.getFile(thumbnail.sha256, thumbnail.bytes, source, signal)
      bytes.set(thumbnail.sha256, thumb)
      onThumbnail?.(thumb)
    }
    const total = media.reduce((sum, m) => sum + m.bytes, 0)
    const report = () => {
      const received = media.reduce(
        (sum, m) => sum + (bytes.has(m.sha256) ? m.bytes : (this.inFlight.get(m.sha256)?.received ?? 0)),
        0,
      )
      onProgress?.({ received, total })
    }
    await Promise.all(
      media.map(async (m) => {
        bytes.set(m.sha256, await this.getFile(m.sha256, m.bytes, source, signal, report))
        report()
      }),
    )

    // Checks every file against the manifest once more, then keeps the scene.
    const pkg = await openScenePackage(manifestBytes, (f) => bytes.get(f.sha256))
    this.cache.add(pkg)
    return pkg
  }

  private getFile(
    sha256: string,
    maxBytes: number,
    source: FileSource,
    signal?: AbortSignalLike,
    onChange?: () => void,
  ): Promise<Uint8Array> {
    const cached = this.cache.getFile(sha256)
    if (cached) return Promise.resolve(cached)
    if (signal?.aborted) return Promise.reject(abortError())

    let job = this.inFlight.get(sha256)
    if (!job) {
      const listeners = new Set<() => void>()
      const canceller = new Canceller()
      const started: InFlight = {
        received: 0,
        listeners,
        waiting: 0,
        canceller,
        promise: source
          .request(sha256, {
            maxBytes,
            signal: canceller.signal,
            onProgress: ({ received }) => {
              started.received = received
              for (const listener of listeners) listener()
            },
          })
          .finally(() => {
            if (this.inFlight.get(sha256) === started) this.inFlight.delete(sha256)
          }),
      }
      job = started
      this.inFlight.set(sha256, job)
    }
    const shared = job
    shared.waiting += 1
    if (onChange) shared.listeners.add(onChange)
    return new Promise((resolve, reject) => {
      let settled = false
      const leave = () => {
        if (settled) return
        settled = true
        stopListening()
        if (onChange) shared.listeners.delete(onChange)
        shared.waiting -= 1
      }
      const stopListening = onAbort(signal, () => {
        leave()
        reject(abortError())
        if (shared.waiting === 0) {
          // Nobody wants it any more. A fetch that comes along later starts afresh.
          if (this.inFlight.get(sha256) === shared) this.inFlight.delete(sha256)
          shared.canceller.abort()
        }
      })
      shared.promise.then(
        (bytes) => {
          leave()
          resolve(bytes)
        },
        (error: unknown) => {
          leave()
          reject(error)
        },
      )
    })
  }
}

/** A manifest file's bytes, parsed and checked. Throws if they aren't one. */
export function parseManifest(bytes: Uint8Array): SceneManifest {
  return parseSceneManifest(JSON.parse(strFromU8(bytes)))
}
