/**
 * Scene format, version 3. Version 2 (no thumbnail) is still read.
 *
 * A scene is one continuous video plus two audio stems (voice only, and no
 * voice), all on one timeline starting at 0. A clip is a time range on that
 * timeline, voiced by one role. Clips are not separate media files: at playback
 * each dub is placed at its clip's offset over the no-voice stem.
 *
 * The manifest is plain JSON. It lists every media file with its SHA-256 hash,
 * so files can be cached and transferred by hash, and a change to the manifest
 * alone (say, a clip timing) never forces a media re-download. Packaging into
 * a.dubbl file lives in scene-package.ts.
 *
 * Times are stored as whole milliseconds so equality and snapping are exact.
 * Show them to users as seconds (msToSeconds).
 */

import { isLicenceId, type LicenceId } from "./licences.js"
import { oneLine } from "./text.js"

export const SCENE_FORMAT_VERSION = 3
/** Versions still read. Version 2 has no thumbnail. */
export const READABLE_FORMAT_VERSIONS = [2, 3] as const
export type SceneFormatVersion = (typeof READABLE_FORMAT_VERSIONS)[number]

// --- Limits for untrusted input (a .dubbl file, or a peer) ---

export const SCENE_LIMITS = {
  maxDurationMs: 10 * 60 * 1000,
  maxTotalBytes: 300 * 1024 * 1024,
  maxClips: 500,
  maxRoles: 50,
  maxIdLength: 64,
  maxNameLength: 100,
  maxLineLength: 500,
  /** How far a stem's length may differ from the video's before the scene is rejected. */
  stemDurationToleranceMs: 100,
} as const

/**
 * How long a new scene may be made: trimming keeps to these, and making a
 * scene from a video outside them is refused. Reading is more lenient
 * (SCENE_LIMITS.maxDurationMs), so scenes made before a limit changed still
 * open and play.
 */
export const NEW_SCENE_MIN_DURATION_MS = 3 * 1000
export const NEW_SCENE_MAX_DURATION_MS = 5 * 60 * 1000

// --- Media ---

/** The only media types a scene may use. */
export const MEDIA_TYPES = {
  video: "video/mp4",
  opus: "audio/ogg; codecs=opus",
} as const

export interface MediaFile {
  /** File name inside a .dubbl package. Plain name, no folders. */
  file: string
  /** MIME type, one of MEDIA_TYPES. */
  type: string
  /** Lowercase hex SHA-256 of the file's bytes. Identifies the file everywhere else. */
  sha256: string
  bytes: number
  durationMs: number
}

export interface SceneMedia {
  /** H.264 video with the original audio mix. */
  original: MediaFile
  /** Dialogue only. Used for "Original voice" and snapping clip edges. */
  voice: MediaFile
  /** Everything but dialogue: the bed dubs play over. */
  noVoice: MediaFile
}

export const MEDIA_KEYS = ["original", "voice", "noVoice"] as const satisfies readonly (keyof SceneMedia)[]

// --- Thumbnail ---

/** The scene's thumbnail: one small still from its video. */
export const THUMBNAIL = {
  type: "image/jpeg",
  file: "thumbnail.jpg",
  maxWidth: 480,
  maxHeight: 270,
  maxBytes: 200 * 1024,
} as const

export interface ThumbnailFile {
  file: string
  type: typeof THUMBNAIL.type
  sha256: string
  bytes: number
  width: number
  height: number
  /** The frame it was taken from. */
  atMs: number
}

/** Where a scene's thumbnail is taken from until someone picks a frame: 1 second in, or the middle of a shorter clip. */
export function defaultThumbnailMs(durationMs: number): number {
  return durationMs < 2000 ? Math.floor(durationMs / 2) : 1000
}

/** Every file a scene is made of besides its manifest: the media, then the thumbnail if it has one. */
export function sceneFiles(manifest: SceneManifest): (MediaFile | ThumbnailFile)[] {
  const files: (MediaFile | ThumbnailFile)[] = MEDIA_KEYS.map((key) => manifest.media[key])
  if (manifest.thumbnail) files.push(manifest.thumbnail)
  return files
}

// --- Roles and clips ---

export interface SceneRole {
  /** Stable random id, so renaming a role changes nothing that refers to it. */
  id: string
  name: string
}

export interface SceneClip {
  id: string
  roleId: string
  startMs: number
  /** Always greater than startMs. Clips may overlap. */
  endMs: number
  /** Script line, shown as a prompt depending on the dubbing mode. */
  line: string
}

/** Required for starter scenes. */
export interface RightsRecord {
  title: string
  sourceUrl: string
  /** One of the licences in licences.ts. */
  licence: LicenceId
  attribution: string
  jurisdictionsChecked: string[]
  /** ISO date, e.g. "2026-11-07". */
  dateVerified: string
}

export interface SceneManifest {
  formatVersion: SceneFormatVersion
  /** Human-readable kebab-case slug. Stays the same across edits; the scene hash identifies a version. */
  id: string
  title: string
  media: SceneMedia
  roles: SceneRole[]
  clips: SceneClip[]
  /** Required from version 3. Absent in version 2 scenes. */
  thumbnail?: ThumbnailFile
  /**
   * The film or show the scene is cut from, shown over its name. Optional,
   * and any scene may have it, licensed or not. Older scenes only have it as
   * rights.title: read it with sceneSourceTitle.
   */
  source?: string
  /** Absent for local test scenes. */
  rights?: RightsRecord
  /**
   * When this version was exported from the editor, as an ISO date and time
   * (e.g. "2026-11-30T14:05:00.000Z"). Part of the scene, so it travels with it
   * through shares and exports. Absent in scenes exported before it existed:
   * shown as unknown.
   */
  modifiedAt?: string
}

/** The film or show a scene is cut from: its source, or for older scenes its rights record's title. "" if neither. */
export function sceneSourceTitle(manifest: Pick<SceneManifest, "source" | "rights">): string {
  return manifest.source?.trim() || manifest.rights?.title.trim() || ""
}

// --- Helpers ---

export function sceneDurationMs(manifest: SceneManifest): number {
  return manifest.media.original.durationMs
}

export function msToSeconds(ms: number): number {
  return ms / 1000
}

export function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1000)
}

/** Clips ordered by start time, then end time. Does not modify the input. */
export function sortClips<T extends SceneClip>(clips: readonly T[]): T[] {
  return [...clips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
}

/** `length` random lowercase letters and digits. Works in browsers and Node. */
function randomChars(length: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  const random = new Uint8Array(length)
  ;(globalThis as unknown as { crypto: { getRandomValues(a: Uint8Array): Uint8Array } }).crypto.getRandomValues(random)
  return Array.from(random, (b) => alphabet[b % alphabet.length]).join("")
}

/** A short random id like "r_k2x9p41m", for roles and clips. */
export function newSceneId(prefix: "r" | "c"): string {
  return `${prefix}_${randomChars(8)}`
}

const SCENE_ID_SUFFIX_LENGTH = 6

/**
 * The id of a brand new scene: its name as a slug plus a random suffix, e.g.
 * "harbour-lights-k2x9p4". The suffix keeps two scenes cut from the same
 * video apart, since an id must name one scene across all its versions.
 */
export function uniqueSceneId(name: string): string {
  const slug = slugify(name)
    .slice(0, SCENE_LIMITS.maxIdLength - SCENE_ID_SUFFIX_LENGTH - 1)
    .replace(/-+$/, "")
  return `${slug || "scene"}-${randomChars(SCENE_ID_SUFFIX_LENGTH)}`
}

/** Turns any name into a valid scene id, e.g. "My Scene!" to "my-scene". */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SCENE_LIMITS.maxIdLength)
  return slug || "scene"
}

// --- Parsing ---

/**
 * Checks untrusted JSON (a file from disk, or a peer) and returns it as a
 * manifest with clips sorted. Unknown fields are ignored, so newer scenes
 * with optional extras still load. Throws an Error describing the first
 * problem found.
 */
export function parseSceneManifest(json: unknown): SceneManifest {
  if (!isObject(json)) throw new Error("Manifest must be a JSON object")
  const formatVersion = json.formatVersion
  if (!READABLE_FORMAT_VERSIONS.includes(formatVersion as SceneFormatVersion)) {
    throw new Error(`Unsupported formatVersion ${String(formatVersion)}, expected ${READABLE_FORMAT_VERSIONS.join(" or ")}`)
  }
  const id = requireString(json.id, "id", SCENE_LIMITS.maxIdLength)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error("id must be lowercase kebab-case, e.g. my-scene")
  const title = requireLine(json.title, "title", SCENE_LIMITS.maxNameLength)

  const media = parseMedia(json.media)
  const durationMs = media.original.durationMs
  const roles = parseRoles(json.roles)
  const clips = parseClips(json.clips, new Set(roles.map((r) => r.id)), durationMs)

  const manifest: SceneManifest = { formatVersion: formatVersion as SceneFormatVersion, id, title, media, roles, clips }
  if (formatVersion === 3) {
    if (json.thumbnail === undefined) throw new Error("A version 3 scene needs a thumbnail")
    manifest.thumbnail = parseThumbnail(json.thumbnail, durationMs)
    if (MEDIA_KEYS.some((k) => media[k].file === manifest.thumbnail!.file)) throw new Error("The thumbnail needs its own file name")
  }
  if (json.source !== undefined) {
    const source = oneLine(requireText(json.source, "source", 1000), SCENE_LIMITS.maxNameLength)
    if (source) manifest.source = source
  }
  if (json.rights !== undefined) {
    const rights = parseRights(json.rights)
    if (rights) manifest.rights = rights
  }
  // A bad date only loses the date, never the scene.
  const modifiedAt = parseModifiedAt(json.modifiedAt)
  if (modifiedAt) manifest.modifiedAt = modifiedAt
  return manifest
}

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/

/** A manifest's modifiedAt, if it's a real ISO date and time. */
export function parseModifiedAt(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40 || !ISO_DATE_TIME.test(value)) return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

function parseMedia(json: unknown): SceneMedia {
  if (!isObject(json)) throw new Error("media must be an object")
  const original = parseMediaFile(json.original, "media.original", MEDIA_TYPES.video)
  const voice = parseMediaFile(json.voice, "media.voice", MEDIA_TYPES.opus)
  const noVoice = parseMediaFile(json.noVoice, "media.noVoice", MEDIA_TYPES.opus)

  if (original.durationMs > SCENE_LIMITS.maxDurationMs) {
    throw new Error(`Scene is longer than the ${SCENE_LIMITS.maxDurationMs / 60000} minute limit`)
  }
  for (const [name, stem] of [["voice", voice], ["noVoice", noVoice]] as const) {
    if (Math.abs(stem.durationMs - original.durationMs) > SCENE_LIMITS.stemDurationToleranceMs) {
      throw new Error(
        `media.${name} is ${msToSeconds(stem.durationMs)}s long but the video is ${msToSeconds(original.durationMs)}s. Stems must line up with the video.`,
      )
    }
  }
  const files = [original, voice, noVoice]
  if (new Set(files.map((f) => f.file)).size !== files.length) throw new Error("Each media file needs its own file name")
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0)
  if (totalBytes > SCENE_LIMITS.maxTotalBytes) {
    throw new Error(`Scene media is larger than the ${SCENE_LIMITS.maxTotalBytes / 1024 / 1024} MB limit`)
  }
  return { original, voice, noVoice }
}

function parseMediaFile(json: unknown, where: string, expectedType: string): MediaFile {
  if (!isObject(json)) throw new Error(`${where} must be an object`)
  const file = requireString(json.file, `${where}.file`, SCENE_LIMITS.maxNameLength)
  if (!/^[A-Za-z0-9._-]+$/.test(file) || file.startsWith(".")) {
    throw new Error(`${where}.file must be a plain file name (letters, digits, dot, dash, underscore)`)
  }
  if (json.type !== expectedType) throw new Error(`${where}.type must be "${expectedType}"`)
  const sha256 = requireString(json.sha256, `${where}.sha256`, 64)
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${where}.sha256 must be 64 lowercase hex characters`)
  return {
    file,
    type: expectedType,
    sha256,
    bytes: requireCount(json.bytes, `${where}.bytes`),
    durationMs: requireCount(json.durationMs, `${where}.durationMs`),
  }
}

function parseThumbnail(json: unknown, durationMs: number): ThumbnailFile {
  if (!isObject(json)) throw new Error("thumbnail must be an object")
  const file = requireString(json.file, "thumbnail.file", SCENE_LIMITS.maxNameLength)
  if (!/^[A-Za-z0-9._-]+$/.test(file) || file.startsWith(".")) {
    throw new Error("thumbnail.file must be a plain file name (letters, digits, dot, dash, underscore)")
  }
  if (json.type !== THUMBNAIL.type) throw new Error(`thumbnail.type must be "${THUMBNAIL.type}"`)
  const sha256 = requireString(json.sha256, "thumbnail.sha256", 64)
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("thumbnail.sha256 must be 64 lowercase hex characters")
  const bytes = requireCount(json.bytes, "thumbnail.bytes")
  if (bytes > THUMBNAIL.maxBytes) throw new Error(`The thumbnail is larger than ${THUMBNAIL.maxBytes / 1024} KB`)
  const width = requireCount(json.width, "thumbnail.width")
  const height = requireCount(json.height, "thumbnail.height")
  if (width < 1 || height < 1 || width > THUMBNAIL.maxWidth || height > THUMBNAIL.maxHeight) {
    throw new Error(`The thumbnail must be at most ${THUMBNAIL.maxWidth}x${THUMBNAIL.maxHeight}`)
  }
  const atMs = requireCount(json.atMs, "thumbnail.atMs")
  if (atMs > durationMs) throw new Error("The thumbnail is from after the scene ends")
  return { file, type: THUMBNAIL.type, sha256, bytes, width, height, atMs }
}

function parseRoles(json: unknown): SceneRole[] {
  if (!Array.isArray(json)) throw new Error("roles must be an array")
  if (json.length > SCENE_LIMITS.maxRoles) throw new Error(`A scene can have at most ${SCENE_LIMITS.maxRoles} roles`)
  const seen = new Set<string>()
  return json.map((raw, i): SceneRole => {
    const where = `roles[${i}]`
    if (!isObject(raw)) throw new Error(`${where} must be an object`)
    const role = {
      id: requireString(raw.id, `${where}.id`, SCENE_LIMITS.maxIdLength),
      name: requireLine(raw.name, `${where}.name`, SCENE_LIMITS.maxNameLength),
    }
    if (seen.has(role.id)) throw new Error(`${where}.id "${role.id}" is used twice`)
    seen.add(role.id)
    return role
  })
}

function parseClips(json: unknown, roleIds: ReadonlySet<string>, durationMs: number): SceneClip[] {
  if (!Array.isArray(json)) throw new Error("clips must be an array")
  if (json.length > SCENE_LIMITS.maxClips) throw new Error(`A scene can have at most ${SCENE_LIMITS.maxClips} clips`)
  const seen = new Set<string>()
  const clips = json.map((raw, i): SceneClip => {
    const where = `clips[${i}]`
    if (!isObject(raw)) throw new Error(`${where} must be an object`)
    const clip: SceneClip = {
      id: requireString(raw.id, `${where}.id`, SCENE_LIMITS.maxIdLength),
      roleId: requireString(raw.roleId, `${where}.roleId`, SCENE_LIMITS.maxIdLength),
      startMs: requireCount(raw.startMs, `${where}.startMs`),
      endMs: requireCount(raw.endMs, `${where}.endMs`),
      line: raw.line === undefined ? "" : oneLine(requireText(raw.line, `${where}.line`, SCENE_LIMITS.maxLineLength), SCENE_LIMITS.maxLineLength),
    }
    if (clip.endMs <= clip.startMs) throw new Error(`${where} must end after it starts`)
    if (clip.endMs > durationMs) throw new Error(`${where} ends after the scene does`)
    if (!roleIds.has(clip.roleId)) throw new Error(`${where}.roleId "${clip.roleId}" is not one of the scene's roles`)
    if (seen.has(clip.id)) throw new Error(`${where}.id "${clip.id}" is used twice`)
    seen.add(clip.id)
    return clip
  })
  return sortClips(clips)
}

/**
 * A rights record, or undefined if its licence isn't one we know (say, the
 * free text older scenes had): the scene still loads, as one with no rights
 * record. Publishing refuses those; see catalog.ts.
 */
function parseRights(json: unknown): RightsRecord | undefined {
  if (!isObject(json)) throw new Error("rights must be an object")
  const max = 1000
  if (!Array.isArray(json.jurisdictionsChecked)) throw new Error("rights.jurisdictionsChecked must be an array")
  const licence = json.licence
  if (!isLicenceId(licence)) return undefined
  return {
    title: requireString(json.title, "rights.title", max),
    sourceUrl: requireString(json.sourceUrl, "rights.sourceUrl", max),
    licence,
    attribution: requireText(json.attribution, "rights.attribution", max),
    jurisdictionsChecked: json.jurisdictionsChecked.map((j, i) =>
      requireString(j, `rights.jurisdictionsChecked[${i}]`, max),
    ),
    dateVerified: requireString(json.dateVerified, "rights.dateVerified", max),
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Any string up to maxLength, empty allowed. */
function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new Error(`${field} must be a string`)
  if (value.length > maxLength) throw new Error(`${field} is longer than ${maxLength} characters`)
  return value
}

/** Non-blank one-line text (see text.ts), from a string up to maxLength. */
function requireLine(value: unknown, field: string, maxLength: number): string {
  const text = oneLine(requireText(value, field, maxLength), maxLength)
  if (!text) throw new Error(`${field} must not be empty`)
  return text
}

/** A non-blank string up to maxLength. */
function requireString(value: unknown, field: string, maxLength: number): string {
  const text = requireText(value, field, maxLength)
  if (!text.trim()) throw new Error(`${field} must not be empty`)
  return text
}

/** A whole number, zero or more (milliseconds, bytes). */
function requireCount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a whole number, zero or more`)
  }
  return value
}
