/**
 * Hashing and packaging for scenes.
 *
 * In memory a scene is a ScenePackage: the manifest, the exact bytes it was
 * read from, and its media files keyed by SHA-256. Every way a scene arrives
 * (a.dubbl file today; a static host or a peer later) produces this same shape,
 * and every way of sending it starts from it.
 *
 * Two kinds of hash:
 * - Each media file's sha256 is in the manifest. It names the file, so a
 *   client asks only for hashes it doesn't have yet.
 * - The scene hash is the SHA-256 of the manifest's exact bytes. Because
 *   the manifest contains the media hashes, it covers the whole scene. The
 *   bytes are never re-serialized after export, so the hash stays stable.
 *
 * A.dubbl file is a zip in "store" mode (no compression, since the media is
 * already compressed) holding manifest.json and the media files and thumbnail
 * under their manifest names. It's always written the same way (that order,
 * fixed timestamps), so a scene packs to the same bytes every time, wherever
 * it's packed.
 */

import { strFromU8, strToU8, unzipSync } from "fflate"
import { parseSceneManifest, sceneFiles, SCENE_LIMITS, THUMBNAIL, type MediaFile, type SceneManifest, type ThumbnailFile } from "./scene.js"
import { concatChunks, ZipWriter, zipSize } from "./zip-archive.js"

export const MANIFEST_FILE_NAME = "manifest.json"
export const DUBBL_EXTENSION = ".dubbl"

export interface ScenePackage {
  manifest: SceneManifest
  /** The manifest exactly as stored or received. Send these bytes, never a re-serialization. */
  manifestBytes: Uint8Array
  /** SHA-256 of manifestBytes: identifies this exact version of the scene. */
  sceneHash: string
  /** Media and thumbnail bytes keyed by sha256. */
  files: ReadonlyMap<string, Uint8Array>
}

/** What finds and checks a scene's file: its name in a .dubbl, its hash anywhere else. */
export type SceneFileRef = Pick<MediaFile, "file" | "sha256" | "bytes">

/** A scene's thumbnail bytes, if it has one. */
export function thumbnailOf(pkg: ScenePackage): Uint8Array | undefined {
  return pkg.manifest.thumbnail && pkg.files.get(pkg.manifest.thumbnail.sha256)
}

// --- Hashing ---

interface WebCryptoSubset {
  subtle: { digest(algorithm: "SHA-256", data: Uint8Array): Promise<ArrayBuffer> }
}

/** Lowercase hex SHA-256, via the Web Crypto API built into browsers and Node. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const { crypto } = globalThis as unknown as { crypto: WebCryptoSubset }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")
}

/** Describes one media file for the manifest, hashing its bytes. */
export async function describeMediaFile(
  file: string,
  type: string,
  bytes: Uint8Array,
  durationMs: number,
): Promise<MediaFile> {
  return { file, type, sha256: await sha256Hex(bytes), bytes: bytes.length, durationMs: Math.round(durationMs) }
}

/** Describes a thumbnail for the manifest, hashing its bytes. */
export async function describeThumbnail(bytes: Uint8Array, width: number, height: number, atMs: number): Promise<ThumbnailFile> {
  return { file: THUMBNAIL.file, type: THUMBNAIL.type, sha256: await sha256Hex(bytes), bytes: bytes.length, width, height, atMs: Math.round(atMs) }
}

// --- Building and checking packages ---

/** Serializes a manifest for export. Only call this once per version, when it is first created. */
export function encodeManifest(manifest: SceneManifest): Uint8Array {
  return strToU8(JSON.stringify(manifest, null, 2) + "\n")
}

/**
 * Checks manifest bytes and the files they name, and returns a package.
 * `lookup` returns the bytes for a file, or undefined if missing: a
 * .dubbl looks them up by file name, a hash-keyed cache by sha256.
 * Throws if the manifest is invalid, a file is missing, or a file's bytes
 * don't match its hash.
 */
export async function openScenePackage(
  manifestBytes: Uint8Array,
  lookup: (file: SceneFileRef) => Uint8Array | undefined,
): Promise<ScenePackage> {
  let json: unknown
  try {
    json = JSON.parse(strFromU8(manifestBytes))
  } catch {
    throw new Error("manifest.json is not valid JSON")
  }
  const manifest = parseSceneManifest(json)

  const files = new Map<string, Uint8Array>()
  for (const file of sceneFiles(manifest)) {
    const bytes = lookup(file)
    if (!bytes) throw new Error(`Missing file ${file.file}`)
    await verifyMediaFile(file, bytes)
    files.set(file.sha256, bytes)
  }
  return { manifest, manifestBytes, sceneHash: await sha256Hex(manifestBytes), files }
}

/** Throws unless `bytes` are exactly the file `media` describes. */
export async function verifyMediaFile(media: SceneFileRef, bytes: Uint8Array): Promise<void> {
  if (bytes.length !== media.bytes) {
    throw new Error(`${media.file} is ${bytes.length} bytes, but the manifest says ${media.bytes}`)
  }
  if ((await sha256Hex(bytes)) !== media.sha256) {
    throw new Error(`${media.file} doesn't match its hash in the manifest. It may be damaged or replaced.`)
  }
}

/** Builds a package from a freshly made manifest and its files' bytes: the media and thumbnail, in any order. */
export async function createScenePackage(manifest: SceneManifest, media: readonly Uint8Array[]): Promise<ScenePackage> {
  const byHash = new Map<string, Uint8Array>()
  for (const bytes of media) byHash.set(await sha256Hex(bytes), bytes)
  return openScenePackage(encodeManifest(manifest), (m) => byHash.get(m.sha256))
}

// --- .dubbl files ---

/** The .dubbl's entries in order: the manifest, then each file under its manifest name. */
function dubblEntries(manifestBytes: Uint8Array, manifest: SceneManifest): { name: string; sha256: string | null; bytes: number }[] {
  return [
    { name: MANIFEST_FILE_NAME, sha256: null, bytes: manifestBytes.length },
    ...sceneFiles(manifest).map((f) => ({ name: f.file, sha256: f.sha256, bytes: f.bytes })),
  ]
}

/** Packs a scene into .dubbl bytes, the same bytes every time. */
export function packDubbl(pkg: ScenePackage): Uint8Array {
  const chunks: Uint8Array[] = []
  const zip = new ZipWriter((chunk) => chunks.push(chunk))
  for (const entry of dubblEntries(pkg.manifestBytes, pkg.manifest)) {
    zip.entry(entry.name)(entry.sha256 ? pkg.files.get(entry.sha256)! : pkg.manifestBytes, true)
  }
  zip.end()
  return concatChunks(chunks)
}

/** The size of a scene's .dubbl, from its manifest alone. */
export function dubblSize(manifestBytes: Uint8Array, manifest: SceneManifest): number {
  return zipSize(dubblEntries(manifestBytes, manifest).map(({ name, bytes }) => ({ name, bytes })))
}

/**
 * Writes a scene's .dubbl as a stream, the same bytes packDubbl makes,
 * reading each file in pieces through `readFile` (which yields its bytes
 * in order), so a big scene is never in memory at once. `onChunk` gets the
 * .dubbl's bytes as they're made.
 */
export async function writeDubbl(
  manifestBytes: Uint8Array,
  manifest: SceneManifest,
  readFile: (sha256: string, bytes: number) => AsyncIterable<Uint8Array>,
  onChunk: (chunk: Uint8Array) => void,
): Promise<void> {
  const zip = new ZipWriter(onChunk)
  for (const entry of dubblEntries(manifestBytes, manifest)) {
    const push = zip.entry(entry.name)
    if (!entry.sha256) {
      push(manifestBytes, true)
      continue
    }
    let written = 0
    for await (const piece of readFile(entry.sha256, entry.bytes)) {
      written += piece.length
      if (written > entry.bytes) throw new Error(`${entry.name} is longer than the manifest says`)
      push(piece, false)
    }
    if (written !== entry.bytes) throw new Error(`${entry.name} is shorter than the manifest says`)
    push(new Uint8Array(0), true)
  }
  zip.end()
}

/** Reads and fully checks .dubbl bytes. Throws with a readable message if anything is wrong. */
export async function unpackDubbl(bytes: Uint8Array): Promise<ScenePackage> {
  // Headroom over the media limit for the manifest and zip headers.
  const maxBytes = SCENE_LIMITS.maxTotalBytes + 1024 * 1024
  if (bytes.length > maxBytes) throw new Error("This .dubbl file is larger than the scene size limit")

  let entries: Record<string, Uint8Array>
  try {
    let declared = 0
    entries = unzipSync(bytes, {
      // Checked before anything is extracted, using sizes from the zip's index.
      filter: (entry) => {
        declared += entry.originalSize
        if (declared > maxBytes) throw new Error("This .dubbl file unpacks to more than the scene size limit")
        return true
      },
    })
  } catch (e) {
    if (e instanceof Error && e.message.includes("size limit")) throw e
    throw new Error("This doesn't look like a .dubbl file (it isn't a readable zip)")
  }

  const manifestBytes = entries[MANIFEST_FILE_NAME]
  if (!manifestBytes) throw new Error(`This .dubbl file has no ${MANIFEST_FILE_NAME}`)
  // Ignores anything else in the zip (e.g. __MACOSX folders from re-zipping).
  return openScenePackage(manifestBytes, (media) => entries[media.file])
}
