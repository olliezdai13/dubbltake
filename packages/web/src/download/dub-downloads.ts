/**
 * The dub videos this player has asked for, made outside any one screen. A
 * video started on Final results keeps going into the lobby, and every screen
 * listing that dub shows the same progress. Each job is keyed by its dub
 * (kept-dubs.ts `dubKey`), so the same round asked for twice is one job.
 *
 * At most MAX_AT_ONCE are made at a time, the rest wait their turn. A finished
 * video is saved straight away. Nothing here knows how a video is
 * made: each job brings its own `make` function, so this is plain logic, and
 * easy to test.
 */

import type { RenderStage } from "./render-dub"

/**
 * Videos made at once. Made in a worker, the video encoder is the limit:
 * benched 2026-11-20, two at once took twice as long as one, so making them
 * one after the other gives the first file in half the time, with the same
 * total time and less memory.
 */
export const MAX_AT_ONCE = 1
/** A finished video's file stays this long after it stops being listed, so a save just started can finish. */
export const RELEASE_DELAY_MS = 60_000

export type DubJob =
  | { state: "queued" }
  | { state: "making"; stage: RenderStage; done: number }
  | { state: "ready"; url: string; fileName: string; missingTakes: number }
  | { state: "failed"; message: string }

export interface DubJobRequest {
  key: string
  fileName: string
  /** Makes the video. Stops (and rejects) when `signal` aborts. */
  make: (signal: AbortSignal, onProgress: (stage: RenderStage, done: number) => void) => Promise<{ file: Blob; missingTakes: number }>
}

export interface DubDownloadsOptions {
  maxAtOnce?: number
  createUrl?: (file: Blob) => string
  revokeUrl?: (url: string) => void
  /** Hands a finished file to the browser's downloads. */
  save?: (url: string, fileName: string) => void
  later?: (fn: () => void, ms: number) => void
}

interface Entry {
  request: DubJobRequest
  job: DubJob
  controller: AbortController | null
}

export class DubDownloads {
  private readonly entries = new Map<string, Entry>()
  /** Keys waiting for a turn, oldest first. */
  private readonly waiting: string[] = []
  private readonly listeners = new Set<() => void>()
  /** The dubs still listed; null until told. A job for any other key is dropped once it's no longer making. */
  private listed: ReadonlySet<string> | null = null
  private readonly maxAtOnce: number
  private readonly createUrl: (file: Blob) => string
  private readonly revokeUrl: (url: string) => void
  private readonly save: (url: string, fileName: string) => void
  private readonly later: (fn: () => void, ms: number) => void

  constructor(options: DubDownloadsOptions = {}) {
    this.maxAtOnce = options.maxAtOnce ?? MAX_AT_ONCE
    this.createUrl = options.createUrl ?? ((file) => URL.createObjectURL(file))
    this.revokeUrl = options.revokeUrl ?? ((url) => URL.revokeObjectURL(url))
    this.save = options.save ?? saveFile
    this.later = options.later ?? ((fn, ms) => void setTimeout(fn, ms))
  }

  /** Where a dub's video is at. Null if it hasn't been asked for (or was cancelled). The same object until it changes. */
  get(key: string): DubJob | null {
    return this.entries.get(key)?.job ?? null
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Asks for a dub's video. Does nothing while one is queued or being made; makes it again if it's done or failed. */
  start(request: DubJobRequest): void {
    const existing = this.entries.get(request.key)
    if (existing && (existing.job.state === "queued" || existing.job.state === "making")) return
    if (existing) this.drop(request.key)
    this.entries.set(request.key, { request, job: { state: "queued" }, controller: null })
    this.waiting.push(request.key)
    this.next()
    this.emit()
  }

  /** Stops a video being made, or takes it out of the queue. */
  cancel(key: string): void {
    if (!this.entries.has(key)) return
    this.drop(key)
    this.next()
    this.emit()
  }

  /**
   * Which dubs are still listed (the next game drops the last one's). The
   * others' files are let go; a video still being made finishes and is
   * saved first, as the player asked for it.
   */
  keepOnly(keys: ReadonlySet<string>): void {
    this.listed = keys
    let changed = false
    for (const [key, entry] of this.entries) {
      if (keys.has(key) || entry.job.state === "making") continue
      this.drop(key)
      changed = true
    }
    if (changed) this.emit()
  }

  /** Stops everything and lets every file go, e.g. on leaving the room. The store can be used again after. */
  clear(): void {
    for (const key of [...this.entries.keys()]) this.drop(key)
    this.listed = null
    this.emit()
  }

  private next(): void {
    let making = [...this.entries.values()].filter((e) => e.job.state === "making").length
    while (making < this.maxAtOnce && this.waiting.length > 0) {
      const key = this.waiting.shift()!
      const entry = this.entries.get(key)
      if (!entry) continue
      making += 1
      void this.make(key, entry)
    }
  }

  private async make(key: string, entry: Entry): Promise<void> {
    const controller = new AbortController()
    entry.controller = controller
    const current = () => this.entries.get(key) === entry && !controller.signal.aborted
    this.update(entry, { state: "making", stage: "mixing", done: 0 })
    try {
      const { file, missingTakes } = await entry.request.make(controller.signal, (stage, done) => {
        if (current()) this.update(entry, { state: "making", stage, done })
      })
      if (!current()) return
      const url = this.createUrl(file)
      entry.controller = null
      this.update(entry, { state: "ready", url, fileName: entry.request.fileName, missingTakes })
      this.save(url, entry.request.fileName)
      if (this.listed && !this.listed.has(key)) this.drop(key)
    } catch (e) {
      if (!current()) return
      entry.controller = null
      this.update(entry, { state: "failed", message: e instanceof Error ? e.message : String(e) })
    } finally {
      this.next()
      this.emit()
    }
  }

  private update(entry: Entry, job: DubJob): void {
    entry.job = job
    this.emit()
  }

  /** Forgets a job: stops it if it's being made, and lets its file go (after a while, in case it's being saved). */
  private drop(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    const queued = this.waiting.indexOf(key)
    if (queued >= 0) this.waiting.splice(queued, 1)
    entry.controller?.abort()
    if (entry.job.state === "ready") {
      const { url } = entry.job
      this.later(() => this.revokeUrl(url), RELEASE_DELAY_MS)
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

/** Hands a file to the browser's downloads. It stays on this machine. */
export function saveFile(url: string, fileName: string): void {
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.click()
}
