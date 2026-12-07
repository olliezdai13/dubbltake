/**
 * Export all: every library scene as a.dubbl in one.zip, for a backup or to
 * move to another browser.
 *
 * It streams. Each scene's.dubbl is written straight into the zip as its files
 * are read from storage in 1 MB pieces, and the zip goes, piece by piece, to a
 * file the player picks (desktop Chrome), or a temporary OPFS file that's then
 * downloaded, or, only where neither exists (older iPhones), a Blob made of the
 * pieces. So memory holds a piece, not the library. Past 4 GB a zip would need
 * zip64, so a bigger library goes out as numbered parts.
 */

import { abortError, DUBBL_EXTENSION, dubblSize, MAX_ZIP_BYTES, writeDubbl, ZipWriter, zipSize, type LibraryScene, type SceneLibrary } from "@dubbltake/shared"
import { fileBaseName } from "../files/file-name"
import { opfsScratchFile } from "./browser-storage"

/** Where a zip's bytes go. */
export interface ZipSink {
  write(chunk: Uint8Array): Promise<void>
  /** Done: saves it (or it's saved already). */
  finish(): Promise<void>
  /** Cancelled: throws it away. */
  discard(): Promise<void>
}

/** The parts of showSaveFilePicker used here: desktop Chrome and Edge have it. */
type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable(): Promise<{ write(data: BufferSource): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>
}>

function savePicker(): SavePicker | null {
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  return typeof picker === "function" ? picker.bind(window) : null
}

export interface ExportProgress {
  scenes: number
  totalScenes: number
  bytes: number
  totalBytes: number
}

/** Each scene's name inside the zip: its title, made unique. */
export function entryNames(scenes: readonly LibraryScene[]): string[] {
  const used = new Map<string, number>()
  return scenes.map((s) => {
    const base = fileBaseName(s.manifest.title, s.manifest.id)
    const n = (used.get(base.toLowerCase()) ?? 0) + 1
    used.set(base.toLowerCase(), n)
    return `${n === 1 ? base : `${base} (${n})`}${DUBBL_EXTENSION}`
  })
}

/** Splits scenes into zips that each stay under the zip limit, in order. */
export function splitIntoParts(sizes: readonly { name: string; bytes: number }[], limit = MAX_ZIP_BYTES): number[][] {
  const parts: number[][] = []
  let current: number[] = []
  let entries: { name: string; bytes: number }[] = []
  sizes.forEach((entry, i) => {
    if (current.length > 0 && zipSize([...entries, entry]) > limit) {
      parts.push(current)
      current = []
      entries = []
    }
    current.push(i)
    entries.push(entry)
  })
  if (current.length > 0) parts.push(current)
  return parts
}

export function exportFileName(date: Date, part: number | null): string {
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  return `dubbltake scenes ${day}${part === null ? "" : ` part ${part}`}.zip`
}

/**
 * Starts asking where to save, if the browser can: call straight from the
 * click, since the picker needs the click's permission. Resolves null
 * when there's no picker, or with "cancelled" if the player closed it.
 */
export function chooseSaveFile(name: string): Promise<ZipSink | null | "cancelled"> {
  const picker = savePicker()
  if (!picker) return Promise.resolve(null)
  return picker({ suggestedName: name, types: [{ description: "Zip of scenes", accept: { "application/zip": [".zip"] } }] }).then(
    async (handle) => {
      const writable = await handle.createWritable()
      return {
        write: (chunk) => writable.write(chunk as BufferSource),
        finish: () => writable.close(),
        discard: () => writable.abort().catch(() => {}),
      }
    },
    (error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled" as const
      return null
    },
  )
}

/** A download through a link, which every browser has. */
function download(blob: Blob, name: string): void {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  const url = link.href
  // A big file can take a while to start; the URL outlives it.
  window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000)
}

/** A sink that saves by downloading once done: through a temporary OPFS file if it can, else pieces in memory. */
async function downloadSink(name: string): Promise<ZipSink> {
  const scratch = await opfsScratchFile(`export-${Date.now()}.zip`)
  if (scratch) {
    const writable = await scratch.handle.createWritable()
    return {
      write: (chunk) => writable.write(chunk as BufferSource),
      finish: async () => {
        await writable.close()
        download(await scratch.handle.getFile(), name)
        // The file is read as the download goes; it's cleaned up long after.
        window.setTimeout(() => void scratch.remove(), 10 * 60_000)
      },
      discard: async () => {
        await writable.abort().catch(() => {})
        await scratch.remove()
      },
    }
  }
  const pieces: Uint8Array[] = []
  return {
    write: async (chunk) => void pieces.push(chunk),
    finish: async () => download(new Blob(pieces as BlobPart[], { type: "application/zip" }), name),
    discard: async () => void (pieces.length = 0),
  }
}

/** How the scenes will go out: how many zips, and how big. Known before anything is read. */
export function exportPlan(scenes: readonly LibraryScene[]): { names: string[]; parts: number[][]; totalBytes: number } {
  const names = entryNames(scenes)
  const sizes = scenes.map((s, i) => ({ name: names[i], bytes: dubblSize(s.manifestBytes, s.manifest) }))
  const parts = splitIntoParts(sizes)
  return { names, parts, totalBytes: parts.reduce((sum, part) => sum + zipSize(part.map((i) => sizes[i])), 0) }
}

export interface ExportOptions {
  /** A file the player already picked (chooseSaveFile), for a library that fits one zip. */
  picked?: ZipSink | null
  /** Where each zip goes instead, by its file name. For tests. */
  sinkFor?: (name: string) => Promise<ZipSink>
  signal?: AbortSignal
  onProgress?: (progress: ExportProgress) => void
  now?: Date
}

/** Writes the scenes out. Rejects with an AbortError if cancelled, having thrown the partial file away. */
export async function exportScenes(library: SceneLibrary, scenes: readonly LibraryScene[], options: ExportOptions = {}): Promise<void> {
  const { names, parts, totalBytes } = exportPlan(scenes)
  if (parts.length > 1) await options.picked?.discard()
  const progress: ExportProgress = { scenes: 0, totalScenes: scenes.length, bytes: 0, totalBytes }
  const date = options.now ?? new Date()
  const { signal } = options

  for (const [p, part] of parts.entries()) {
    const name = exportFileName(date, parts.length > 1 ? p + 1 : null)
    const sink = parts.length === 1 && options.picked ? options.picked : await (options.sinkFor ?? downloadSink)(name)
    let pending: Uint8Array[] = []
    const flush = async () => {
      for (const chunk of pending) {
        await sink.write(chunk)
        progress.bytes += chunk.length
      }
      pending = []
      options.onProgress?.({ ...progress })
    }
    try {
      const zip = new ZipWriter((chunk) => pending.push(chunk))
      for (const i of part) {
        if (signal?.aborted) throw abortError()
        const scene = scenes[i]
        const push = zip.entry(names[i])
        await writeDubbl(
          scene.manifestBytes,
          scene.manifest,
          async function* (sha256, bytes) {
            for await (const piece of library.readPieces(sha256, bytes, signal)) {
              await flush()
              yield piece
            }
          },
          (chunk) => push(chunk, false),
        )
        push(new Uint8Array(0), true)
        await flush()
        progress.scenes += 1
        options.onProgress?.({ ...progress })
      }
      zip.end()
      await flush()
      await sink.finish()
    } catch (error) {
      await sink.discard()
      throw error
    }
  }
}
