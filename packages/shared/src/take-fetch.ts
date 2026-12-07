/**
 * Getting every player's takes from the host, for the reveal. Each take is
 * fetched as soon as the host's state names it, while dubbing is still going
 * on, so the host's upload is spread over the round instead of all landing just
 * before the reveal. Nothing plays them until then.
 *
 * A fetch that fails is tried again after TAKE_RETRY_FIRST_MS, then after twice
 * as long each time, and after TAKE_FETCH_ATTEMPTS tries in all the take is
 * given up on: `isLost` says so, and the reveal plays its line silent. A new
 * file link means a new fetcher, so a player who re-joins gets another go at
 * every take.
 *
 * Like the scene fetcher, it only needs a way to fetch a file by hash, so it
 * has no browser or WebRTC dependency. Takes are kept in memory only, and only
 * while the state still names them: a re-record drops the take it replaces (and
 * any retry of it), and a new round (no dubs) drops them all.
 */

import type { DubRef } from "./game-state.js"
import { defaultScheduler, type Scheduler } from "./scheduler.js"

/** The first retry of a failed fetch comes after this; each one after waits twice as long. */
export const TAKE_RETRY_FIRST_MS = 1000
/** Tries in all, the first included, before a take is given up on: retries after 1, 2, 4 and 8 s. */
export const TAKE_FETCH_ATTEMPTS = 5

export interface TakeFetcherOptions {
  /** Fetches a file from the host by hash, at most maxBytes, checked against the hash. */
  fetchFile: (sha256: string, maxBytes: number) => Promise<Uint8Array>
  /** Takes this player already has (their own), which needn't be fetched. */
  local?: (sha256: string) => Uint8Array | undefined
  /** Called whenever a take arrives, is dropped or is given up on. */
  onChange?: () => void
  schedule?: Scheduler
}

export interface TakeProgress {
  /** Takes named in the state that this player has. */
  have: number
  /** Takes named in the state that this player has given up on. */
  lost: number
  total: number
}

export class TakeFetcher {
  private readonly files = new Map<string, Uint8Array>()
  private readonly inFlight = new Set<string>()
  /** Failed tries so far of each take still wanted, by sha256. Cleared once it arrives. */
  private readonly failures = new Map<string, number>()
  /** Retries waiting to run, by sha256, as functions that cancel them. */
  private readonly retries = new Map<string, () => void>()
  /** Takes given up on, by sha256. */
  private readonly lost = new Set<string>()
  /** The takes the state names, by sha256, with their size. */
  private wanted = new Map<string, number>()
  private closed = false
  private readonly fetchFile: TakeFetcherOptions["fetchFile"]
  private readonly local: (sha256: string) => Uint8Array | undefined
  private readonly onChange: () => void
  private readonly schedule: Scheduler

  constructor(options: TakeFetcherOptions) {
    this.fetchFile = options.fetchFile
    this.local = options.local ?? (() => undefined)
    this.onChange = options.onChange ?? (() => {})
    this.schedule = options.schedule ?? defaultScheduler
  }

  /** A take's file, if this player has it. */
  get(sha256: string): Uint8Array | undefined {
    return this.local(sha256) ?? this.files.get(sha256)
  }

  /** Whether this take was given up on after TAKE_FETCH_ATTEMPTS tries, so it won't arrive. */
  isLost(sha256: string): boolean {
    return this.lost.has(sha256) && this.get(sha256) === undefined
  }

  /** How many of the given takes this player has, and how many it has given up on. */
  progress(dubs: Record<string, DubRef>): TakeProgress {
    const refs = Object.values(dubs)
    return {
      have: refs.filter((d) => this.get(d.sha256) !== undefined).length,
      lost: refs.filter((d) => this.isLost(d.sha256)).length,
      total: refs.length,
    }
  }

  /**
   * Call with the state's dubs whenever they change: fetches the takes it
   * names that this player lacks, and drops any it no longer names, along
   * with their retries.
   */
  sync(dubs: Record<string, DubRef>): void {
    if (this.closed) return
    this.wanted = new Map(Object.values(dubs).map((d) => [d.sha256, d.bytes]))
    let dropped = false
    for (const sha256 of this.files.keys()) {
      if (!this.wanted.has(sha256)) dropped = this.files.delete(sha256) || dropped
    }
    for (const sha256 of this.lost) {
      if (!this.wanted.has(sha256)) dropped = this.lost.delete(sha256) || dropped
    }
    for (const [sha256, cancel] of this.retries) {
      if (this.wanted.has(sha256)) continue
      cancel()
      this.retries.delete(sha256)
    }
    for (const sha256 of this.failures.keys()) {
      if (!this.wanted.has(sha256)) this.failures.delete(sha256)
    }
    for (const sha256 of this.wanted.keys()) this.fetchIfNeeded(sha256)
    if (dropped) this.onChange()
  }

  /** Drops every take and stops fetching. */
  close(): void {
    this.closed = true
    for (const cancel of this.retries.values()) cancel()
    this.retries.clear()
    this.files.clear()
    this.failures.clear()
    this.lost.clear()
    this.wanted.clear()
  }

  /** Fetches a wanted take this player lacks, unless a fetch or a retry of it is on its way, or it was given up on. */
  private fetchIfNeeded(sha256: string): void {
    const bytes = this.wanted.get(sha256)
    if (this.closed || bytes === undefined || this.get(sha256) !== undefined) return
    if (this.inFlight.has(sha256) || this.retries.has(sha256) || this.lost.has(sha256)) return
    this.inFlight.add(sha256)
    this.fetchFile(sha256, bytes).then(
      (file) => {
        this.inFlight.delete(sha256)
        // Replaced while it was on its way, or this fetcher is done with.
        if (this.closed || !this.wanted.has(sha256)) return
        this.failures.delete(sha256)
        this.files.set(sha256, file)
        this.onChange()
      },
      () => {
        this.inFlight.delete(sha256)
        if (this.closed || !this.wanted.has(sha256)) return
        this.failed(sha256)
      },
    )
  }

  /** Tries again later, waiting twice as long each time, or gives up once it has tried enough. */
  private failed(sha256: string): void {
    const failures = (this.failures.get(sha256) ?? 0) + 1
    this.failures.set(sha256, failures)
    if (failures >= TAKE_FETCH_ATTEMPTS) {
      this.lost.add(sha256)
      this.onChange()
      return
    }
    const cancel = this.schedule(() => {
      this.retries.delete(sha256)
      this.fetchIfNeeded(sha256)
    }, TAKE_RETRY_FIRST_MS * 2 ** (failures - 1))
    this.retries.set(sha256, cancel)
  }
}
