/**
 * The starter pack's catalog (`catalog/v1.json` on the starter scenes host): a
 * small index of every starter scene, with what's worth listing, filtering and
 * sorting on, so nobody fetches a manifest just to decide whether a scene fits.
 * Picking a scene then fetches its manifest by sceneHash, which is checked, so
 * a stale or wrong entry can only fail, never load a different scene.
 *
 * Entries are made from manifests by catalogEntry (at publish time, never by
 * hand), and read back by parseCatalog. Display order is array order.
 */

import { describeSelectedScene } from "./game-state.js"
import { isLicenceId, type LicenceId } from "./licences.js"
import { sceneFiles, sceneSourceTitle, SCENE_LIMITS } from "./scene.js"
import type { ScenePackage } from "./scene-package.js"
import { oneLine } from "./text.js"

export const CATALOG_FORMAT_VERSION = 1
/** Where the catalog lives on the starter scenes host. A breaking change gets a new path, so older clients keep working. */
export const CATALOG_PATH = "catalog/v1.json"
/** About 250 bytes a scene, so this is thousands of scenes: anything bigger is refused before parsing. */
export const CATALOG_MAX_BYTES = 1024 * 1024
export const CATALOG_MAX_SCENES = 2000

export interface CatalogEntry {
  sceneHash: string
  /** The manifest's id: stays the same across versions of a scene. */
  id: string
  title: string
  durationMs: number
  /** Roles with at least one line: the most players who can all have a part. */
  roles: number
  /** Lines across those roles. */
  lines: number
  /** The manifest, media and thumbnail: what a player downloads. */
  bytes: number
  licence: LicenceId
  /** ISO date it was first published, e.g. "2026-11-25". */
  addedAt: string
  /** The scene's thumbnail on the scenes host (`files/<sha256>`). Absent only in catalogs from before thumbnails. */
  thumbnailSha256?: string
  /**
   * The pack it belongs to: the film or show it's cut from (its source title,
   * see sceneSourceTitle), so the Scene Browser can group a film's
   * scenes. Absent in catalogs from before packs.
   */
  pack?: string
}

export interface Catalog {
  formatVersion: typeof CATALOG_FORMAT_VERSION
  scenes: CatalogEntry[]
}

const SHA256 = /^[0-9a-f]{64}$/
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** A scene's catalog entry. Throws for a scene that can't be published: one with no rights record. */
export function catalogEntry(pkg: ScenePackage, addedAt: string): CatalogEntry {
  const { manifest } = pkg
  if (!manifest.rights) throw new Error(`"${manifest.title}" has no rights record, so it can't be a starter scene`)
  if (!ISO_DATE.test(addedAt)) throw new Error(`addedAt must be a date like 2026-11-25, not "${addedAt}"`)
  const { roles } = describeSelectedScene(pkg.sceneHash, manifest)
  return {
    sceneHash: pkg.sceneHash,
    id: manifest.id,
    title: manifest.title,
    durationMs: manifest.media.original.durationMs,
    roles: roles.length,
    lines: roles.reduce((sum, r) => sum + r.clipIds.length, 0),
    bytes: pkg.manifestBytes.length + sceneFiles(manifest).reduce((sum, f) => sum + f.bytes, 0),
    licence: manifest.rights.licence,
    addedAt,
    ...(manifest.thumbnail && { thumbnailSha256: manifest.thumbnail.sha256 }),
    ...(oneLine(sceneSourceTitle(manifest), SCENE_LIMITS.maxNameLength) && { pack: oneLine(sceneSourceTitle(manifest), SCENE_LIMITS.maxNameLength) }),
  }
}

/**
 * Checks untrusted JSON as a catalog. Throws if it isn't one at all. An
 * entry this client can't use (say, a licence added after it was built, or
 * a hash already listed) is left out rather than failing the whole
 * catalog. Unknown fields are ignored, so entries can gain optional extras.
 */
export function parseCatalog(json: unknown): Catalog {
  if (!isObject(json)) throw new Error("Catalog must be a JSON object")
  if (json.formatVersion !== CATALOG_FORMAT_VERSION) {
    throw new Error(`Unsupported catalog formatVersion ${String(json.formatVersion)}, expected ${CATALOG_FORMAT_VERSION}`)
  }
  if (!Array.isArray(json.scenes)) throw new Error("Catalog scenes must be an array")
  const seen = new Set<string>()
  const scenes: CatalogEntry[] = []
  for (const value of json.scenes.slice(0, CATALOG_MAX_SCENES)) {
    const entry = parseEntry(value)
    if (!entry || seen.has(entry.sceneHash)) continue
    seen.add(entry.sceneHash)
    scenes.push(entry)
  }
  return { formatVersion: CATALOG_FORMAT_VERSION, scenes }
}

function parseEntry(json: unknown): CatalogEntry | null {
  if (!isObject(json)) return null
  const { sceneHash, id, title, durationMs, roles, lines, bytes, licence, addedAt, thumbnailSha256, pack } = json
  if (typeof sceneHash !== "string" || !SHA256.test(sceneHash)) return null
  if (typeof id !== "string" || id.length > SCENE_LIMITS.maxIdLength || !SLUG.test(id)) return null
  const cleanTitle = typeof title === "string" ? oneLine(title, SCENE_LIMITS.maxNameLength) : ""
  if (!cleanTitle) return null
  if (!isIntIn(durationMs, 1, SCENE_LIMITS.maxDurationMs)) return null
  if (!isIntIn(roles, 1, SCENE_LIMITS.maxRoles) || !isIntIn(lines, roles, SCENE_LIMITS.maxClips)) return null
  if (!isIntIn(bytes, 1, SCENE_LIMITS.maxTotalBytes)) return null
  if (!isLicenceId(licence)) return null
  if (typeof addedAt !== "string" || !ISO_DATE.test(addedAt)) return null
  const entry: CatalogEntry = { sceneHash, id, title: cleanTitle, durationMs, roles, lines, bytes, licence, addedAt }
  // A bad thumbnail hash only loses the picture, not the scene.
  if (typeof thumbnailSha256 === "string" && SHA256.test(thumbnailSha256)) entry.thumbnailSha256 = thumbnailSha256
  // Likewise a bad pack only loses the grouping.
  const cleanPack = typeof pack === "string" ? oneLine(pack, SCENE_LIMITS.maxNameLength) : ""
  if (cleanPack) entry.pack = cleanPack
  return entry
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
}
