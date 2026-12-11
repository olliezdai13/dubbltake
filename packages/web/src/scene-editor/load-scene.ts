/**
 * Loads a scene into the browser, from either:
 *
 * - a .dubbl file, or a scene received from the host (a finished scene:
 *   manifest plus media, checked against its hashes), or
 * - a video and its two stems for a new scene, already converted to the
 *   scene formats (convert-media.ts).
 *
 * And trims an open scene to a part of itself (trimScene).
 *
 * And exports the result back to .dubbl bytes. Files stay in the browser.
 * Nothing is uploaded anywhere.
 */

import {
  createScenePackage,
  describeMediaFile,
  describeThumbnail,
  MEDIA_KEYS,
  MEDIA_TYPES,
  packDubbl,
  SCENE_FORMAT_VERSION,
  SCENE_LIMITS,
  uniqueSceneId,
  unpackDubbl,
  type RightsRecord,
  type SceneClip,
  type SceneManifest,
  type SceneMedia,
  type ScenePackage,
  type SceneRole,
} from "@dubbltake/shared"
import { decodeOggOpusFile } from "../audio/opus-decode"
import { trimStem, trimVideo, type ConvertProgress } from "./convert-media"
import { trimProblem, type TrimRange } from "./trim-model"

type MediaKey = keyof SceneMedia

/** One media file in memory, with what the manifest needs to describe it. */
export interface LocalMedia {
  file: string
  type: string
  bytes: Uint8Array
  durationMs: number
}

export interface LocalScene {
  id: string
  title: string
  /** Object URL for the original video. Revoke with URL.revokeObjectURL when done. */
  videoUrl: string
  voice: AudioBuffer
  noVoice: AudioBuffer
  media: Record<MediaKey, LocalMedia>
  /** The manifest it was opened from. Null for a new scene made from a folder. */
  manifest: SceneManifest | null
  /** Identifies the opened version (SHA-256 of its manifest). Null for a new scene. */
  sceneHash: string | null
}

/** The three files of a new scene, in the scene formats (see convert-media.ts). */
export type PreparedSceneMedia = Record<MediaKey, { file: string; type: string; bytes: Uint8Array }>

/**
 * A new scene from a video and its stems. Throws if a stem's length is too
 * far from the video's, since every clip time is shared between the three.
 */
export async function loadNewScene(media: PreparedSceneMedia, title: string, ctx: BaseAudioContext): Promise<LocalScene> {
  return checkStems(await finishLoading(media, ctx, { id: uniqueSceneId(title), title, manifest: null, sceneHash: null }))
}

/**
 * The scene cut to `range`: its video and both stems, starting at the
 * range's start. The lines aren't part of a LocalScene: the editor moves
 * them (trim-model.ts trimLines). It's a new version, so it has no hash yet.
 */
export async function trimScene(scene: LocalScene, range: TrimRange, ctx: BaseAudioContext, onProgress: ConvertProgress): Promise<LocalScene> {
  const problem = trimProblem(range, scene.media.original.durationMs)
  if (problem) throw new Error(problem)
  // The video is most of the work; the stems and decoding take the last part of the bar, so it never sits at 100%.
  const original = await trimVideo(scene.media.original.bytes, range, (done) => onProgress(done * TRIM_VIDEO_SHARE))
  const [voice, noVoice] = await Promise.all([trimStem(scene.voice, range, "voice"), trimStem(scene.noVoice, range, "no-voice")])
  onProgress(TRIM_STEMS_DONE)
  const trimmed = checkStems(await finishLoading({ original, voice, noVoice }, ctx, { id: scene.id, title: scene.title, manifest: scene.manifest, sceneHash: null }))
  onProgress(1)
  return trimmed
}

/** How much of a trim's progress bar the video takes, and where it stands once the stems are cut too. */
const TRIM_VIDEO_SHARE = 0.8
const TRIM_STEMS_DONE = 0.9

/** The scene, if both stems are as long as its video; throws if not, since every clip time is shared between the three. */
function checkStems(scene: LocalScene): LocalScene {
  const video = scene.media.original.durationMs
  for (const [key, label] of [
    ["voice", "voices-only"],
    ["noVoice", "no-voices"],
  ] as const) {
    const off = scene.media[key].durationMs - video
    if (Math.abs(off) > SCENE_LIMITS.stemDurationToleranceMs) {
      URL.revokeObjectURL(scene.videoUrl)
      throw new Error(
        `The ${label} audio is ${(Math.abs(off) / 1000).toFixed(1)} s ${off > 0 ? "longer" : "shorter"} than the video. ` +
          "Both audio files must be made from this exact video, so every line lines up.",
      )
    }
  }
  return scene
}

export async function loadDubblFile(file: File, ctx: BaseAudioContext): Promise<LocalScene> {
  return loadScenePackage(await unpackDubbl(new Uint8Array(await file.arrayBuffer())), ctx)
}

/** Decodes a scene already in memory (opened from a file, or received from the host) for playback. */
export async function loadScenePackage(pkg: ScenePackage, ctx: BaseAudioContext): Promise<LocalScene> {
  const { manifest } = pkg
  const raw = Object.fromEntries(
    MEDIA_KEYS.map((key) => {
      const m = manifest.media[key]
      return [key, { file: m.file, type: m.type, bytes: pkg.files.get(m.sha256)! }] as const
    }),
  ) as Record<MediaKey, Omit<LocalMedia, "durationMs">>

  return finishLoading(raw, ctx, { id: manifest.id, title: manifest.title, manifest, sceneHash: pkg.sceneHash })
}

export interface SceneEdits {
  title: string
  /** The film or show it's cut from; empty for none. */
  source?: string
  roles: SceneRole[]
  clips: SceneClip[]
  rights?: RightsRecord
  /** The thumbnail's bytes (JPEG) and where it was taken from (thumbnail.ts). */
  thumbnail: { bytes: Uint8Array; width: number; height: number; atMs: number }
  /** When the export happens, for the scene's date modified. Now, unless a test says otherwise. */
  now?: Date
}

/**
 * Builds a .dubbl file from a loaded scene and the editor's current roles
 * and clips. `video` replaces the loaded video's bytes (made smaller for
 * export, convert-media.ts `compressVideo`); the loaded scene keeps its own.
 * Throws if invalid.
 */
export async function exportDubbl(scene: LocalScene, edits: SceneEdits, video?: Uint8Array): Promise<{ bytes: Uint8Array; sceneHash: string }> {
  const bytesOf = (key: MediaKey) => (key === "original" && video ? video : scene.media[key].bytes)
  const media = {} as SceneMedia
  for (const key of MEDIA_KEYS) {
    const m = scene.media[key]
    media[key] = await describeMediaFile(m.file, m.type, bytesOf(key), m.durationMs)
  }
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id: scene.id,
    title: edits.title.trim(),
    media,
    roles: edits.roles,
    clips: edits.clips,
  }
  const { thumbnail } = edits
  manifest.thumbnail = await describeThumbnail(thumbnail.bytes, thumbnail.width, thumbnail.height, thumbnail.atMs)
  const source = edits.source?.trim()
  if (source) manifest.source = source
  if (edits.rights) manifest.rights = edits.rights
  // Every export is a new version: when it was made travels with the scene.
  manifest.modifiedAt = (edits.now ?? new Date()).toISOString()
  const pkg = await createScenePackage(manifest, [...MEDIA_KEYS.map(bytesOf), thumbnail.bytes])
  return { bytes: packDubbl(pkg), sceneHash: pkg.sceneHash }
}

async function finishLoading(
  raw: Record<MediaKey, Omit<LocalMedia, "durationMs">>,
  ctx: BaseAudioContext,
  info: Pick<LocalScene, "id" | "title" | "manifest" | "sceneHash">,
): Promise<LocalScene> {
  const videoUrl = URL.createObjectURL(new Blob([raw.original.bytes as BlobPart], { type: MEDIA_TYPES.video }))
  try {
    const [videoSec, voice, noVoice] = await Promise.all([
      videoDuration(videoUrl, raw.original.file),
      decode(raw.voice),
      decode(raw.noVoice),
    ])
    const ms = (sec: number) => Math.round(sec * 1000)
    return {
      ...info,
      videoUrl,
      voice,
      noVoice,
      media: {
        original: { ...raw.original, durationMs: ms(videoSec) },
        voice: { ...raw.voice, durationMs: ms(voice.duration) },
        noVoice: { ...raw.noVoice, durationMs: ms(noVoice.duration) },
      },
    }
  } catch (e) {
    URL.revokeObjectURL(videoUrl)
    throw e
  }

  async function decode(media: Omit<LocalMedia, "durationMs">): Promise<AudioBuffer> {
    try {
      // The stems are Ogg Opus, which Safari on iPhone can't decode itself.
      return await decodeOggOpusFile(ctx, media.bytes)
    } catch {
      throw new Error(`Couldn't decode ${media.file} as audio`)
    }
  }
}

/** The video's length in seconds, as the browser plays it. */
export function videoDuration(url: string, fileName: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video")
    video.preload = "metadata"
    video.onloadedmetadata = () => resolve(video.duration)
    video.onerror = () => reject(new Error(`This browser can't play ${fileName}`))
    video.src = url
  })
}
