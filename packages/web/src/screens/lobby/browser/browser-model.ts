/**
 * What the Scene library shows: public scenes from the catalog, this player's
 * own and other players' as one kind of tile, All scenes' filters over them,
 * and their order. The shelves' recommendations are in the shared package
 * (recommend.ts). Everything is local and pure.
 */

import {
  describeSelectedScene,
  isGoodFit,
  recommended,
  type RecContext,
  sceneSourceTitle,
  type CatalogEntry,
  type LibraryScene,
  type LibraryVia,
  type LicenceId,
  type RightsRecord,
  type SceneManifest,
  type RoomScene,
  type VideoQualityId,
} from "@dubbltake/shared"
import { formatClock } from "../../format"
import { fuzzyMatch } from "./fuzzy"

/** Public: the starter pack. Mine: this player's library. Room: other players' libraries (the host's included). */
export type SceneSource = "public" | "mine" | "room"

/** One tile: what every scene shows, wherever it's from. */
export interface BrowserScene {
  sceneHash: string
  source: SceneSource
  title: string
  durationMs: number
  /** Roles with at least one line: the most players who can all have a part. */
  roles: number
  lines: number
  /** What a player downloads. */
  bytes: number
  /** The film or show it's cut from (its source title), or null: shown over its name and searched with it. */
  pack: string | null
  licence: LicenceId | null
  /** The thumbnail's URL when it's known straight away (public scenes), else null. */
  thumbnail: string | null
  /** The thumbnail's file, for library and host scenes, whose pictures load from storage or the host. */
  thumbnailSha256: string | null
  /** The manifest's id: the same across versions. */
  id: string | null
  /** Library scenes: when it came in, and how. */
  addedAt: string | null
  via: LibraryVia | null
  sharedBy: string | null
  /** Library and host scenes: when this version was exported, if the scene says. */
  modifiedAt: string | null
  quality: VideoQualityId | null
  /** Room scenes: who has it, by player id, the host first when they do. */
  owners: readonly string[] | null
}

const NO_LIBRARY_FIELDS = { thumbnailSha256: null, id: null, addedAt: null, via: null, sharedBy: null, modifiedAt: null, quality: null, owners: null } as const

export function fromCatalog(entry: CatalogEntry, thumbnailUrl: (sha256: string) => string): BrowserScene {
  return {
    sceneHash: entry.sceneHash,
    source: "public",
    title: entry.title,
    durationMs: entry.durationMs,
    roles: entry.roles,
    lines: entry.lines,
    bytes: entry.bytes,
    pack: entry.pack ?? null,
    licence: entry.licence,
    thumbnail: entry.thumbnailSha256 ? thumbnailUrl(entry.thumbnailSha256) : null,
    ...NO_LIBRARY_FIELDS,
    id: entry.id,
  }
}

/** A scene in this player's library. */
export function fromLibrary(scene: LibraryScene): BrowserScene {
  const { manifest } = scene
  return {
    sceneHash: scene.sceneHash,
    source: "mine",
    title: manifest.title,
    durationMs: manifest.media.original.durationMs,
    roles: scene.roles,
    lines: scene.lines,
    bytes: scene.bytes,
    pack: sceneSourceTitle(manifest) || null,
    licence: manifest.rights?.licence ?? null,
    thumbnail: null,
    thumbnailSha256: manifest.thumbnail?.sha256 ?? null,
    id: manifest.id,
    addedAt: scene.addedAt,
    via: scene.via,
    sharedBy: scene.sharedBy,
    modifiedAt: manifest.modifiedAt ?? null,
    quality: scene.quality,
    owners: null,
  }
}

/** A scene in someone else's library in the room. */
export function fromRoom(info: RoomScene): BrowserScene {
  return {
    sceneHash: info.sceneHash,
    source: "room",
    title: info.title,
    durationMs: info.durationMs,
    roles: info.roles,
    lines: info.lines,
    bytes: info.bytes,
    pack: info.pack ?? null,
    licence: info.licence ?? null,
    thumbnail: null,
    thumbnailSha256: info.thumbnailSha256 ?? null,
    id: info.id,
    addedAt: null,
    via: null,
    sharedBy: null,
    modifiedAt: info.modifiedAt ?? null,
    quality: info.quality ?? null,
    owners: info.owners,
  }
}

/** Whose a room scene is, e.g. "Olive's" or "Olive's and Jo's", from players' names by id. */
export function ownersLabel(owners: readonly string[], names: ReadonlyMap<string, string>): string {
  const known = owners.map((id) => names.get(id)).filter((n): n is string => n !== undefined)
  if (known.length === 0) return "Someone's"
  const first = `${known[0]}'s`
  if (known.length === 1) return first
  if (known.length === 2) return `${first} and ${known[1]}'s`
  return `${first} and ${known.length - 1} more`
}

// --- Filters ---

export type SceneLength = "short" | "medium" | "long"

/** Where short ends and long starts. */
export const SHORT_MAX_MS = 60_000
export const MEDIUM_MAX_MS = 150_000

export const LENGTHS: readonly { value: SceneLength; label: string; hint: string }[] = [
  { value: "short", label: "Short", hint: `Under ${formatClock(SHORT_MAX_MS / 1000)}` },
  { value: "medium", label: "Medium", hint: `${formatClock(SHORT_MAX_MS / 1000)} to ${formatClock(MEDIUM_MAX_MS / 1000)}` },
  { value: "long", label: "Long", hint: `Over ${formatClock(MEDIUM_MAX_MS / 1000)}` },
]

export function lengthOf(durationMs: number): SceneLength {
  return durationMs < SHORT_MAX_MS ? "short" : durationMs <= MEDIUM_MAX_MS ? "medium" : "long"
}

/** The exact role counts the Players filter offers, after "Good for N players". */
export const ROLE_COUNTS = [2, 3, 4, 5, 6] as const

/** Which scenes: public (the starter pack), custom (yours and other players'), or both. */
export type SourceFilter = "public" | "custom" | null

/** "fit": good for the room's players (recommend.ts); a number: exactly that many roles. */
export type PlayersFilter = "fit" | number | null

export type SceneSort = "recommended" | "newest" | "shortest" | "roles" | "name"

export const SORTS: readonly { value: SceneSort; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "newest", label: "Newest added" },
  { value: "shortest", label: "Shortest first" },
  { value: "roles", label: "Most roles" },
  { value: "name", label: "A to Z" },
]

/** All scenes' search, filters and order. */
export interface BrowserFilters {
  /** Fuzzy, against the scene's name and its film together: every word typed must match one or the other. */
  query: string
  source: SourceFilter
  players: PlayersFilter
  length: SceneLength | null
  sort: SceneSort
}

export const NO_FILTERS: BrowserFilters = { query: "", source: null, players: null, length: null, sort: "recommended" }

/** Whether anything narrows the list (the order doesn't). */
export function isNarrowed(f: BrowserFilters): boolean {
  return f.query.trim() !== "" || f.source !== null || f.players !== null || f.length !== null
}

/** Whether a scene matches a search: its name and its film together. */
export function matchesQuery(query: string, s: Pick<BrowserScene, "title" | "pack">): boolean {
  return fuzzyMatch(query, s.pack ? `${s.title} ${s.pack}` : s.title)
}

/** `players`: how many are in the room, for "Good for N players". */
export function filterScenes(scenes: readonly BrowserScene[], f: BrowserFilters, players: number): BrowserScene[] {
  return scenes.filter(
    (s) =>
      (f.source === null || (f.source === "public" ? s.source === "public" : s.source !== "public")) &&
      (f.players === null || (f.players === "fit" ? isGoodFit(s.roles, players) : s.roles === f.players)) &&
      (f.length === null || lengthOf(s.durationMs) === f.length) &&
      matchesQuery(f.query, s),
  )
}

// --- Order ---

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })

/** A to Z by the scene's name ("Part 9" before "Part 10"). */
export function sortByName(scenes: readonly BrowserScene[]): BrowserScene[] {
  return [...scenes].sort((a, b) => byName(a.title, b.title))
}

/** Newest added to this browser first; scenes it doesn't have (public, other players') after them, A to Z. */
export function sortByNewest(scenes: readonly BrowserScene[]): BrowserScene[] {
  return sortByName(scenes).sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""))
}

/** All scenes in the chosen order. `ctx` is for Recommended. */
export function sortScenes(scenes: readonly BrowserScene[], sort: SceneSort, ctx: RecContext): BrowserScene[] {
  const named = sortByName(scenes)
  switch (sort) {
    case "recommended":
      return recommended(named, ctx)
    case "newest":
      return sortByNewest(named)
    case "shortest":
      return named.sort((a, b) => a.durationMs - b.durationMs)
    case "roles":
      return named.sort((a, b) => b.roles - a.roles)
    case "name":
      return named
  }
}

// --- Details ---

export interface SceneDetails {
  /** Dubbable roles in scene order, with how many lines each has. */
  roles: { id: string; name: string; lines: number }[]
  rights: RightsRecord | null
}

export function detailsOf(sceneHash: string, manifest: SceneManifest): SceneDetails {
  const { roles } = describeSelectedScene(sceneHash, manifest)
  return { roles: roles.map((r) => ({ id: r.id, name: r.name, lines: r.clipIds.length })), rights: manifest.rights ?? null }
}

/** A download size, e.g. "18 MB", "6.2 MB" or "1.4 GB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  const mb = bytes / 1e6
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** A date for details, e.g. "30 Nov 2026", or "Unknown". */
export function formatDate(iso: string | null): string {
  if (!iso) return "Unknown"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Unknown"
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

/** A date and time for comparing versions, e.g. "30 Nov 2026, 14:05", or "Unknown". */
export function formatDateTime(iso: string | null): string {
  if (!iso) return "Unknown"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Unknown"
  return date.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

/** How a library scene came in, for its details. */
export function viaLabel(scene: Pick<BrowserScene, "via" | "sharedBy">): string | null {
  if (scene.via === "upload") return "You added it"
  if (scene.via === "kept") return "Kept from a game"
  if (scene.via === "shared") return scene.sharedBy ? `Shared by ${scene.sharedBy}` : "Shared with you"
  return null
}

/** The one in a list of library and public scenes for each hash, the library's winning (it has more to show). */
export function mergeSources(...lists: (readonly BrowserScene[])[]): BrowserScene[] {
  const seen = new Set<string>()
  const out: BrowserScene[] = []
  for (const list of lists) {
    for (const scene of list) {
      if (seen.has(scene.sceneHash)) continue
      seen.add(scene.sceneHash)
      out.push(scene)
    }
  }
  return out
}
