/**
 * Bringing scenes into the library one at a time, however they come (picked
 * files, a zip of them, a scene kept from a game), with the same rules every
 * way: a scene already here is skipped and counted, another version of one here
 * asks the player what to do, and one that doesn't fit is taken back and
 * counted.
 */

import { abortError, isAbortError, type AbortSignalLike } from "./abort.js"
import type { ScenePackage } from "./scene-package.js"
import { isLibraryFull, planImport, type LibraryScene, type LibraryVia, type SceneLibrary, type VersionChoice } from "./scene-library.js"
import type { VideoQualityId } from "./video-quality.js"

/** One scene to bring in. `load` reads and checks it, and throws with a readable message if it can't. */
export interface ImportItem {
  /** What the player knows it as: its file name, or a zip's name and its file's. */
  name: string
  load: () => Promise<ScenePackage>
}

export interface ImportSummary {
  /** Scene hashes added, in the order they came. */
  added: string[]
  /** Every scene that's in the library now, added or already there, in the order they came. */
  inLibrary: string[]
  /** Already here, so skipped. */
  duplicates: number
  /** Other versions taken out for a new one. */
  replaced: number
  /** Other versions the player chose not to bring in. */
  skipped: number
  /** Couldn't be read, with why. */
  failed: { name: string; reason: string }[]
  /** Didn't fit in the browser's storage. */
  full: number
  /** Stopped before the end. */
  cancelled: boolean
}

export interface ImportOptions {
  via: LibraryVia
  /** Asks what to do with another version of scenes already here. */
  decide: (incoming: ScenePackage, others: LibraryScene[]) => Promise<VersionChoice>
  /** The scene's video quality, if it can tell. */
  quality?: (pkg: ScenePackage) => Promise<VideoQualityId | null>
  signal?: AbortSignalLike
  /** After each scene: how many done so far. */
  onProgress?: (done: number) => void
  /** Each scene read that's in the library afterwards (added or already there), while it's still in memory. */
  onScene?: (pkg: ScenePackage) => void
}

export function emptySummary(): ImportSummary {
  return { added: [], inLibrary: [], duplicates: 0, replaced: 0, skipped: 0, failed: [], full: 0, cancelled: false }
}

/** Brings each item in, in order. Never throws for one bad item: the summary says what happened to each. */
export async function importScenes(library: SceneLibrary, items: AsyncIterable<ImportItem> | Iterable<ImportItem>, options: ImportOptions): Promise<ImportSummary> {
  const summary = emptySummary()
  let done = 0
  try {
    for await (const item of items) {
      if (options.signal?.aborted) throw abortError()
      await importOne(library, item, options, summary)
      options.onProgress?.(++done)
    }
  } catch (error) {
    if (!isAbortError(error)) throw error
    summary.cancelled = true
  }
  return summary
}

async function importOne(library: SceneLibrary, item: ImportItem, options: ImportOptions, summary: ImportSummary): Promise<void> {
  let pkg: ScenePackage
  try {
    pkg = await item.load()
  } catch (error) {
    if (isAbortError(error)) throw error
    summary.failed.push({ name: item.name, reason: error instanceof Error ? error.message : String(error) })
    return
  }
  const plan = planImport(library.getScenes(), { sceneHash: pkg.sceneHash, id: pkg.manifest.id })
  if (plan.kind === "duplicate") {
    summary.duplicates += 1
    summary.inLibrary.push(pkg.sceneHash)
    options.onScene?.(pkg)
    return
  }
  let replace: string[] = []
  if (plan.kind === "version") {
    const choice = await options.decide(pkg, plan.others)
    if (options.signal?.aborted) throw abortError()
    if (choice === "skip") {
      summary.skipped += 1
      return
    }
    if (choice === "replace") replace = plan.others.map((s) => s.sceneHash)
  }
  const quality = (await options.quality?.(pkg).catch(() => null)) ?? null
  try {
    await library.add(pkg, { via: options.via, replace, quality })
    summary.added.push(pkg.sceneHash)
    summary.inLibrary.push(pkg.sceneHash)
    summary.replaced += replace.length
    options.onScene?.(pkg)
  } catch (error) {
    if (isLibraryFull(error)) summary.full += 1
    else summary.failed.push({ name: item.name, reason: error instanceof Error ? error.message : String(error) })
  }
}

/** One line saying what an import did, e.g. "3 scenes added. 2 were already in your scenes." */
export function describeImport(summary: ImportSummary): string {
  const parts: string[] = []
  const n = summary.added.length
  if (n > 0) parts.push(`Added ${n} ${n === 1 ? "scene" : "scenes"}.`)
  if (summary.replaced > 0) parts.push(`${summary.replaced} older ${summary.replaced === 1 ? "version" : "versions"} replaced.`)
  if (summary.duplicates > 0) parts.push(`${summary.duplicates} ${summary.duplicates === 1 ? "was" : "were"} already in your scenes.`)
  if (summary.skipped > 0) parts.push(`${summary.skipped} skipped.`)
  if (summary.full > 0) parts.push(`${summary.full} didn't fit: your browser is out of space for scenes.`)
  if (summary.failed.length === 1) {
    const [{ name, reason }] = summary.failed
    parts.push(`Couldn't read ${name}: ${reason.replace(/\.$/, "")}.`)
  } else if (summary.failed.length > 1) {
    const names = summary.failed.slice(0, 3).map((f) => f.name).join(", ")
    const more = summary.failed.length > 3 ? ` and ${summary.failed.length - 3} more` : ""
    parts.push(`Couldn't read ${names}${more}.`)
  }
  if (summary.cancelled) parts.push("Stopped.")
  return parts.join(" ") || "Nothing to add."
}
