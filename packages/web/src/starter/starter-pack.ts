/**
 * The starter pack, as this visit sees it: the catalog, fetched once and kept
 * in memory, and the source every player uses for starter scenes' files. A
 * scene's roles and rights come from its manifest (a few KB, checked by hash),
 * fetched when its details are first opened in the Scene Browser and kept for
 * the visit. Manifests for playing go through each room's SceneFetcher, like
 * any file.
 */

import {
  CATALOG_MAX_BYTES,
  MANIFEST_MAX_BYTES,
  parseCatalog,
  parseSceneManifest,
  type Catalog,
  type FileSource,
  type SceneManifest,
} from "@dubbltake/shared"
import { HttpFileSource } from "./http-file-source"
import { catalogUrl, SCENES_URL } from "./scenes-host"

export class StarterPack {
  private readonly base: string
  private readonly fetch: typeof fetch
  private catalog: Promise<Catalog> | null = null
  private readonly manifests = new Map<string, Promise<SceneManifest>>()
  /** Where starter scenes' files come from. */
  readonly source: FileSource

  constructor(base: string, options: { fetch?: typeof fetch; source?: FileSource } = {}) {
    this.base = base
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.source = options.source ?? new HttpFileSource(base, { fetch: this.fetch })
  }

  /** The catalog, fetched on first use. A failed fetch isn't kept, so calling again tries again. Bound, so it can be passed around. */
  readonly getCatalog = (): Promise<Catalog> => {
    if (!this.catalog) {
      this.catalog = this.load().catch((e: unknown) => {
        this.catalog = null
        throw e
      })
    }
    return this.catalog
  }

  /** A starter scene's manifest, for its roles and rights. A failed fetch isn't kept, so asking again tries again. Bound. */
  readonly getManifest = (sceneHash: string): Promise<SceneManifest> => {
    let manifest = this.manifests.get(sceneHash)
    if (!manifest) {
      manifest = this.source
        .request(sceneHash, { maxBytes: MANIFEST_MAX_BYTES })
        .then((bytes) => parseSceneManifest(JSON.parse(new TextDecoder().decode(bytes))))
      manifest.catch(() => this.manifests.delete(sceneHash))
      this.manifests.set(sceneHash, manifest)
    }
    return manifest
  }

  private async load(): Promise<Catalog> {
    const response = await this.fetch(catalogUrl(this.base), { credentials: "omit" })
    if (!response.ok) throw new Error(`The scenes host answered ${response.status} for the catalog`)
    const text = await response.text()
    if (text.length > CATALOG_MAX_BYTES) throw new Error("The catalog is too big")
    return parseCatalog(JSON.parse(text))
  }
}

/** This visit's starter pack, from the configured scenes host. */
export const starterPack = new StarterPack(SCENES_URL)
