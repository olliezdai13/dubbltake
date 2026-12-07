/**
 * Getting a player's takes to the host: each new take of a line is offered as
 * soon as it's ready, and counts as sent once the host's state names its hash
 * for that line. If that doesn't happen in time it's offered again, then marked
 * failed so the player can send it again by hand. Getting a take ready
 * (encoding and hashing it) that takes too long is marked failed too, and its
 * result is ignored if it turns up later. A newer take of a line replaces an
 * older one still on its way.
 *
 * Front-end agnostic: encoding the audio is up to the caller, which hands over
 * the finished offer. No browser APIs.
 */

import type { SubmitTakeIntent } from "./actions.js"
import type { DubRef } from "./game-state.js"
import { defaultScheduler, type Scheduler } from "./scheduler.js"

/** A take the host hasn't confirmed by then is offered again. */
export const RESEND_AFTER_MS = 8000
/** Offers of one take before it's marked failed. */
export const MAX_SEND_ATTEMPTS = 3
/** A take still not ready to send by then (a stuck encoder, say) is marked failed. Encoding a line normally takes well under a second. */
export const PREPARE_TIMEOUT_MS = 5_000

export type UploadStatus =
  /** The caller is getting the take ready (encoding it). */
  | { state: "encoding" }
  | { state: "sending" }
  /** `earlier`: the host has a take from before this uploader existed (the player re-joined), so there's no copy here. */
  | { state: "sent"; earlier: boolean }
  | { state: "failed"; message: string }

/** A take ready to send to the host: what SUBMIT_TAKE says about it (its size comes from the file), plus the file. */
export type TakeUpload = Omit<SubmitTakeIntent, "type" | "bytes"> & { file: Uint8Array }

export function takeIntent(take: TakeUpload): SubmitTakeIntent {
  const { file, ...details } = take
  return { type: "SUBMIT_TAKE", ...details, bytes: file.length }
}

/** What the uploader needs of an offer: which line, and which file. The rest is passed through. */
export interface TakeOffer {
  clipId: string
  sha256: string
}

type Entry<T> =
  | { state: "encoding"; generation: number }
  | { state: "sending"; generation: number; offer: T }
  | { state: "failed"; generation: number; message: string; offer?: T }

export interface TakeUploaderOptions<T> {
  /** Offers a take to the host. Called again for each resend. */
  submit: (offer: T) => void
  /** Called whenever a line's status may have changed. */
  onChange?: () => void
  schedule?: Scheduler
}

export class TakeUploader<T extends TakeOffer> {
  private readonly entries = new Map<string, Entry<T>>()
  /** Bumped per line on each new take, so a slower earlier one is dropped. */
  private readonly generations = new Map<string, number>()
  private readonly timers = new Map<string, () => void>()
  private dubs: Record<string, DubRef> = {}
  private readonly submit: (offer: T) => void
  private readonly onChange: () => void
  private readonly schedule: Scheduler

  constructor(options: TakeUploaderOptions<T>) {
    this.submit = options.submit
    this.onChange = options.onChange ?? (() => {})
    this.schedule = options.schedule ?? defaultScheduler
  }

  /** Call with the state's dubs whenever they change. */
  sync(dubs: Record<string, DubRef>): void {
    this.dubs = dubs
  }

  /**
   * A new take of a line is on its way: shows it as encoding, and replaces
   * any earlier take of the line. Returns the ticket to send() or fail() it
   * with. If neither comes within PREPARE_TIMEOUT_MS, the take is marked
   * failed and a later send() or fail() for this ticket is ignored.
   */
  begin(clipId: string): number {
    const generation = (this.generations.get(clipId) ?? 0) + 1
    this.generations.set(clipId, generation)
    this.cancelResend(clipId)
    this.set(clipId, { state: "encoding", generation })
    this.timers.set(
      clipId,
      this.schedule(() => {
        this.timers.delete(clipId)
        if (this.isPreparing(clipId, generation)) this.set(clipId, { state: "failed", generation, message: "Getting it ready took too long." })
      }, PREPARE_TIMEOUT_MS),
    )
    return generation
  }

  /** The take is ready: offers it, unless a newer take of the line has begun since or it timed out. */
  send(ticket: number, offer: T): void {
    if (this.isPreparing(offer.clipId, ticket)) this.offer(offer, ticket, 1)
  }

  /** The take couldn't be got ready, unless a newer one has begun since or it already timed out. */
  fail(clipId: string, ticket: number, message: string): void {
    if (!this.isPreparing(clipId, ticket)) return
    this.cancelResend(clipId)
    this.set(clipId, { state: "failed", generation: ticket, message })
  }

  /**
   * Offers a failed take again, if it got as far as being ready. Returns
   * false if there's nothing here to offer (it failed before it was ready),
   * in which case the caller has to get it ready again.
   */
  retry(clipId: string): boolean {
    const entry = this.entries.get(clipId)
    if (entry?.state !== "failed" || !entry.offer || !this.isLatest(clipId, entry.generation)) return false
    this.offer(entry.offer, entry.generation, 1)
    return true
  }

  /** A line's status. "Sent" is read from the dubs given, which the host's state decides. */
  statusOf(clipId: string, dubs: Record<string, DubRef>, ownId: string | null): UploadStatus | null {
    const dub = dubs[clipId]
    const ownDub = dub && dub.playerId === ownId ? dub : undefined
    const entry = this.entries.get(clipId)
    if (!entry) return ownDub ? { state: "sent", earlier: true } : null
    switch (entry.state) {
      case "encoding":
        return { state: "encoding" }
      case "sending":
        return ownDub?.sha256 === entry.offer.sha256 ? { state: "sent", earlier: false } : { state: "sending" }
      case "failed":
        return { state: "failed", message: entry.message }
    }
  }

  /**
   * Cancels pending resends and timeouts. Not final: offering a take later works as
   * usual, so a UI can call this from an unmount that turns out not to be
   * one (React's StrictMode remounts components once in development).
   */
  close(): void {
    for (const cancel of this.timers.values()) cancel()
    this.timers.clear()
  }

  private offer(offer: T, generation: number, attempt: number): void {
    const { clipId } = offer
    this.set(clipId, { state: "sending", generation, offer })
    this.submit(offer)
    this.cancelResend(clipId)
    this.timers.set(
      clipId,
      this.schedule(() => {
        this.timers.delete(clipId)
        if (this.dubs[clipId]?.sha256 === offer.sha256 || !this.isLatest(clipId, generation)) return
        if (attempt < MAX_SEND_ATTEMPTS) this.offer(offer, generation, attempt + 1)
        else this.set(clipId, { state: "failed", generation, message: "The host didn't get it.", offer })
      }, RESEND_AFTER_MS),
    )
  }

  private isLatest(clipId: string, generation: number): boolean {
    return this.generations.get(clipId) === generation
  }

  /** Whether this take of the line is the latest and still being got ready. */
  private isPreparing(clipId: string, generation: number): boolean {
    const entry = this.entries.get(clipId)
    return this.isLatest(clipId, generation) && entry?.state === "encoding" && entry.generation === generation
  }

  private cancelResend(clipId: string): void {
    this.timers.get(clipId)?.()
    this.timers.delete(clipId)
  }

  private set(clipId: string, entry: Entry<T>): void {
    this.entries.set(clipId, entry)
    this.onChange()
  }
}
