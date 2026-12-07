/**
 * The scene library as the UI uses it: one per tab, across rooms. It runs
 * imports, Export all and keeping scenes from a game, and asks the player what
 * to do with another version of a scene they have, through one prompt at a time
 * (`prompt` in the view, answered with `answer`). No React here: components
 * subscribe.
 */

import {
  compareModified,
  describeImport,
  describeSelectedScene,
  sceneFiles,
  importScenes,
  isAbortError,
  planImport,
  type ImportItem,
  type ImportSummary,
  type LibraryScene,
  type SceneLibrary,
  type ScenePackage,
  type SharedSceneInfo,
  type VersionChoice,
  type VideoQualityId,
} from "@dubbltake/shared"
import { askToKeepStorage, openLibrary, sceneQuality } from "./open-library"
import { chooseSaveFile, exportFileName, exportPlan, exportScenes, type ExportProgress } from "./export-library"
import { sceneItems } from "./import-files"

/** One side of a version prompt: what the player compares. */
export interface VersionSide {
  sceneHash: string
  title: string
  modifiedAt: string | null
  lines: number
  roles: number
  durationMs: number
  bytes: number
  quality: SharedSceneInfo["quality"] | null
  /** When it entered the library (mine only). */
  addedAt: string | null
}

export interface VersionPrompt {
  incoming: VersionSide
  /** The versions already here. */
  mine: VersionSide[]
  /** Which is newer by date modified: "incoming", "mine", or null if it can't tell. */
  newer: "incoming" | "mine" | null
  /** Where it's coming from, for the heading: "Importing", or who's sending it. */
  from: string
  /** How many more prompts this batch may still ask, for "Do this for all". */
  more: number
}

export interface ExportJob {
  progress: ExportProgress
  state: "running" | "done" | "failed" | "cancelled"
  error?: string
}

export interface ImportJob {
  state: "running" | "done"
  done: number
  /** One line on how it went, once done. */
  note: string | null
}

export interface LibraryHubView {
  library: SceneLibrary | null
  scenes: readonly LibraryScene[]
  /** Scenes added this visit, newest first: they get a "New" flag. */
  fresh: ReadonlySet<string>
  prompt: VersionPrompt | null
  importJob: ImportJob | null
  exportJob: ExportJob | null
  /** Said once, when opening found scenes the browser had cleared. */
  cleared: number
}

export function sideOfScene(scene: LibraryScene): VersionSide {
  return {
    sceneHash: scene.sceneHash,
    title: scene.manifest.title,
    modifiedAt: scene.manifest.modifiedAt ?? null,
    lines: scene.lines,
    roles: scene.roles,
    durationMs: scene.manifest.media.original.durationMs,
    bytes: scene.bytes,
    quality: scene.quality,
    addedAt: scene.addedAt,
  }
}

export function sideOfPackage(pkg: ScenePackage): VersionSide {
  const { roles } = describeSelectedScene(pkg.sceneHash, pkg.manifest)
  return {
    sceneHash: pkg.sceneHash,
    title: pkg.manifest.title,
    modifiedAt: pkg.manifest.modifiedAt ?? null,
    lines: roles.reduce((n, r) => n + r.clipIds.length, 0),
    roles: roles.length,
    durationMs: pkg.manifest.media.original.durationMs,
    bytes: pkg.manifestBytes.length + sceneFiles(pkg.manifest).reduce((n, f) => n + f.bytes, 0),
    quality: null,
    addedAt: null,
  }
}

/** Each package's quality, read once even when asked for twice (the prompt, then keeping it). */
const qualities = new WeakMap<ScenePackage, Promise<VideoQualityId | null>>()
function quality(pkg: ScenePackage): Promise<VideoQualityId | null> {
  let q = qualities.get(pkg)
  if (!q) {
    q = sceneQuality(pkg)
    qualities.set(pkg, q)
  }
  return q
}

export function sideOfInfo(info: SharedSceneInfo): VersionSide {
  return {
    sceneHash: info.sceneHash,
    title: info.title,
    modifiedAt: info.modifiedAt ?? null,
    lines: info.lines,
    roles: info.roles,
    durationMs: info.durationMs,
    bytes: info.bytes,
    quality: info.quality ?? null,
    addedAt: null,
  }
}

/** Which side is newer, by date modified. */
export function newerSide(incoming: VersionSide, mine: readonly VersionSide[]): VersionPrompt["newer"] {
  const latestMine = [...mine].sort((a, b) => compareModified(b.modifiedAt ?? undefined, a.modifiedAt ?? undefined))[0]
  const c = compareModified(incoming.modifiedAt ?? undefined, latestMine?.modifiedAt ?? undefined)
  return c > 0 ? "incoming" : c < 0 ? "mine" : null
}

/** Keeps one answer for the rest of a batch, once the player says "Do this for all". */
class Batch {
  private all: VersionChoice | null = null
  remaining: number
  constructor(remaining: number) {
    this.remaining = remaining
  }
  answered(choice: VersionChoice, forAll: boolean): void {
    if (forAll) this.all = choice
  }
  get choice(): VersionChoice | null {
    return this.all
  }
}

export class LibraryHub {
  private view: LibraryHubView = { library: null, scenes: [], fresh: new Set(), prompt: null, importJob: null, exportJob: null, cleared: 0 }
  private readonly listeners = new Set<() => void>()
  private pending: { resolve: (answer: { choice: VersionChoice; forAll: boolean }) => void } | null = null
  /** Prompts wait their turn: one on screen at a time. */
  private promptQueue: Promise<unknown> = Promise.resolve()
  private exportAbort: AbortController | null = null
  private importAbort: AbortController | null = null

  private opened = false
  private readonly openStore: () => Promise<SceneLibrary>

  /** @param open opens the library: this browser's, unless a mock or test hands in another. */
  constructor(open: () => Promise<SceneLibrary> = openLibrary) {
    this.openStore = open
  }

  /** Opens the library, once, the first time anything looks at it. */
  private open(): void {
    if (this.opened) return
    this.opened = true
    void this.openStore().then((library) => {
      library.subscribe(() => this.set({ scenes: library.getScenes() }))
      this.set({ library, scenes: library.getScenes(), cleared: library.opened.cleared })
    })
  }

  getView(): LibraryHubView {
    this.open()
    return this.view
  }

  subscribe(listener: () => void): () => void {
    this.open()
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dismissCleared(): void {
    this.set({ cleared: 0 })
  }

  /** Answers the version prompt on screen. */
  answer(choice: VersionChoice, forAll: boolean): void {
    const pending = this.pending
    this.pending = null
    this.set({ prompt: null })
    pending?.resolve({ choice, forAll })
  }

  /**
   * Brings scenes into the library from picked or dropped files (.dubbl
   * or .zip). `onScene` sees each scene that's in the library after, while
   * it's in memory (the lobby adds them to the game). Resolves with what
   * happened; the note shows in the activity strip.
   */
  async importFiles(files: readonly File[], onScene?: (pkg: ScenePackage) => void): Promise<ImportSummary> {
    // How many scenes are coming is known up front unless a zip is among them.
    const total = files.every((f) => f.name.toLowerCase().endsWith(".dubbl")) ? files.length : null
    return this.runImport(sceneItems(files), "upload", "Importing", onScene, false, total)
  }

  /** Keeps a scene from a game in the library: one tap in the lobby. */
  keep(pkg: ScenePackage): Promise<ImportSummary> {
    const item: ImportItem = { name: pkg.manifest.title, load: async () => pkg }
    return this.runImport([item], "kept", "Keeping", undefined, true, 1)
  }

  cancelImport(): void {
    this.importAbort?.abort()
  }

  dismissImport(): void {
    if (this.view.importJob?.state === "done") this.set({ importJob: null })
  }

  /** Takes scenes out of the library. Files other kept scenes use stay. */
  async remove(sceneHashes: readonly string[]): Promise<void> {
    const library = this.view.library
    if (!library) return
    await library.remove(sceneHashes)
    const fresh = new Set(this.view.fresh)
    for (const h of sceneHashes) fresh.delete(h)
    this.set({ fresh })
  }

  /**
   * Export all, or just `scenes`. Call straight from a click: on desktop
   * Chrome it first asks where to save.
   */
  exportAll(scenes?: readonly LibraryScene[]): void {
    const library = this.view.library
    if (!library || this.view.exportJob?.state === "running") return
    const list = scenes ?? library.getScenes()
    if (list.length === 0) return
    const plan = exportPlan(list)
    // The picker needs the click, so it's asked for before anything else waits.
    const picking = plan.parts.length === 1 ? chooseSaveFile(exportFileName(new Date(), null)) : Promise.resolve(null)
    const abort = new AbortController()
    this.exportAbort = abort
    const progress: ExportProgress = { scenes: 0, totalScenes: list.length, bytes: 0, totalBytes: plan.totalBytes }
    void picking.then(async (picked) => {
      if (picked === "cancelled") return
      this.set({ exportJob: { progress, state: "running" } })
      try {
        await exportScenes(library, list, {
          picked,
          signal: abort.signal,
          onProgress: (p) => this.set({ exportJob: { progress: p, state: "running" } }),
        })
        this.set({ exportJob: { progress: { ...progress, scenes: list.length, bytes: plan.totalBytes }, state: "done" } })
      } catch (error) {
        const cancelled = isAbortError(error) || abort.signal.aborted
        this.set({
          exportJob: { progress, state: cancelled ? "cancelled" : "failed", error: cancelled ? undefined : error instanceof Error ? error.message : String(error) },
        })
      } finally {
        if (this.exportAbort === abort) this.exportAbort = null
      }
    })
  }

  cancelExport(): void {
    this.exportAbort?.abort()
  }

  dismissExport(): void {
    if (this.view.exportJob?.state !== "running") this.set({ exportJob: null })
  }

  /**
   * Before getting scenes from the room: for each that's another version
   * of scenes here, asks what to do. Resolves with the scenes to get (those
   * skipped left out) and, for each, the versions it replaces.
   */
  async planGet<T extends SharedSceneInfo>(scenes: readonly T[], from: string): Promise<{ get: T[]; replace: Map<string, readonly string[]> }> {
    const library = this.view.library
    const replace = new Map<string, readonly string[]>()
    if (!library) return { get: [...scenes], replace }
    const wanted = scenes.filter((s) => !library.has(s.sceneHash))
    const clashes: { info: T; others: LibraryScene[] }[] = []
    for (const info of wanted) {
      const plan = planImport(library.getScenes(), info)
      if (plan.kind === "version") clashes.push({ info, others: plan.others })
    }
    const skipped = new Set<string>()
    const batch = new Batch(clashes.length)
    for (const { info, others } of clashes) {
      batch.remaining -= 1
      const choice = await this.ask(sideOfInfo(info), others, from, batch)
      if (choice === "skip") skipped.add(info.sceneHash)
      if (choice === "replace") replace.set(info.sceneHash, others.map((o) => o.sceneHash))
    }
    if (wanted.length > 0) askToKeepStorage()
    return { get: wanted.filter((s) => !skipped.has(s.sceneHash)), replace }
  }

  // --- Inside ---

  private async runImport(
    items: AsyncIterable<ImportItem> | Iterable<ImportItem>,
    via: "upload" | "kept",
    from: string,
    onScene?: (pkg: ScenePackage) => void,
    quiet = false,
    /** How many scenes are coming, if known: "Do the same for the rest" shows only when some are still to come. */
    total: number | null = null,
  ): Promise<ImportSummary> {
    const library = this.view.library ?? (await this.openStore())
    askToKeepStorage()
    const abort = new AbortController()
    this.importAbort = abort
    if (!quiet) this.set({ importJob: { state: "running", done: 0, note: null } })
    const batch = new Batch(total ?? Infinity)
    let done = 0
    try {
      const summary = await importScenes(library, items, {
        via,
        signal: abort.signal,
        quality,
        decide: async (incoming, others) => {
          batch.remaining = total === null ? Infinity : total - done - 1
          return this.ask({ ...sideOfPackage(incoming), quality: await quality(incoming) }, others, from, batch)
        },
        onProgress: (n) => {
          done = n
          if (!quiet) this.set({ importJob: { state: "running", done: n, note: null } })
        },
        onScene,
      })
      const fresh = new Set([...summary.added, ...this.view.fresh])
      // Keeping one scene says nothing when it works (its button fills in), but says why when it doesn't.
      const failed = summary.failed.length > 0 || summary.full > 0
      this.set({ fresh, importJob: quiet && !failed ? this.view.importJob : { state: "done", done: summary.added.length, note: describeImport(summary) } })
      return summary
    } finally {
      if (this.importAbort === abort) this.importAbort = null
    }
  }

  private ask(incoming: VersionSide, others: readonly LibraryScene[], from: string, batch: Batch): Promise<VersionChoice> {
    if (batch.choice) return Promise.resolve(batch.choice)
    const run = this.promptQueue.then(
      () =>
        new Promise<VersionChoice>((resolve) => {
          if (batch.choice) return resolve(batch.choice)
          const mine = others.map(sideOfScene)
          this.pending = {
            resolve: ({ choice, forAll }) => {
              batch.answered(choice, forAll)
              resolve(choice)
            },
          }
          this.set({ prompt: { incoming, mine, newer: newerSide(incoming, mine), from, more: Number.isFinite(batch.remaining) ? Math.max(0, batch.remaining) : 1 } })
        }),
    )
    this.promptQueue = run.catch(() => {})
    return run
  }

  private set(change: Partial<LibraryHubView>): void {
    this.view = { ...this.view, ...change }
    for (const listener of this.listeners) listener()
  }
}

/** This tab's library hub. */
export const libraryHub = new LibraryHub()
