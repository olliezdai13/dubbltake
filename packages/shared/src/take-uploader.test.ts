import { beforeEach, describe, expect, it } from "vitest"
import type { DubRef } from "./game-state.js"
import { MAX_SEND_ATTEMPTS, PREPARE_TIMEOUT_MS, RESEND_AFTER_MS, TakeUploader, type TakeOffer } from "./take-uploader.js"

const dub = (sha256: string, playerId = "me"): DubRef => ({ playerId, sha256, bytes: 10, sceneStartMs: 0, takeCount: 1, complete: true })

describe("TakeUploader", () => {
  let submitted: TakeOffer[]
  let timers: { fn: () => void; ms: number; cancelled: boolean }[]
  let uploader: TakeUploader<TakeOffer>
  let dubs: Record<string, DubRef>

  beforeEach(() => {
    submitted = []
    timers = []
    dubs = {}
    uploader = new TakeUploader({
      submit: (offer) => submitted.push(offer),
      schedule: (fn, ms) => {
        const timer = { fn, ms, cancelled: false }
        timers.push(timer)
        return () => (timer.cancelled = true)
      },
    })
  })

  const status = (clipId = "c1") => uploader.statusOf(clipId, dubs, "me")
  /** Runs every live timer. */
  const tick = () => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.fn()
  }
  /** The host's state names the take. */
  const hostGot = (clipId: string, sha256: string) => {
    dubs = { ...dubs, [clipId]: dub(sha256) }
    uploader.sync(dubs)
  }

  it("shows encoding, then sending, then sent once the host's state names the take", () => {
    const ticket = uploader.begin("c1")
    expect(status()).toEqual({ state: "encoding" })
    uploader.send(ticket, { clipId: "c1", sha256: "a" })
    expect(submitted).toEqual([{ clipId: "c1", sha256: "a" }])
    expect(status()).toEqual({ state: "sending" })
    hostGot("c1", "a")
    expect(status()).toEqual({ state: "sent", earlier: false })
    // No resend once it's there.
    tick()
    expect(submitted).toHaveLength(1)
  })

  it("offers a take again while the host hasn't got it, then marks it failed, and can send it again", () => {
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "a" })
    for (let i = 1; i < MAX_SEND_ATTEMPTS; i++) tick()
    expect(submitted).toHaveLength(MAX_SEND_ATTEMPTS)
    expect(timers.at(-1)!.ms).toBe(RESEND_AFTER_MS)
    tick()
    expect(status()).toEqual({ state: "failed", message: "The host didn't get it." })

    expect(uploader.retry("c1")).toBe(true)
    expect(submitted).toHaveLength(MAX_SEND_ATTEMPTS + 1)
    expect(status()).toEqual({ state: "sending" })
  })

  it("drops an older take that finishes encoding after a newer one began", () => {
    const old = uploader.begin("c1")
    const latest = uploader.begin("c1")
    uploader.send(old, { clipId: "c1", sha256: "old" })
    uploader.fail("c1", old, "too late anyway")
    expect(submitted).toEqual([])
    expect(status()).toEqual({ state: "encoding" })
    uploader.send(latest, { clipId: "c1", sha256: "new" })
    expect(submitted.map((o) => o.sha256)).toEqual(["new"])
  })

  it("stops resending a take once a newer one of the line begins", () => {
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "old" })
    uploader.begin("c1")
    tick()
    expect(submitted.map((o) => o.sha256)).toEqual(["old"])
  })

  it("keeps lines apart", () => {
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "a" })
    uploader.send(uploader.begin("c2"), { clipId: "c2", sha256: "b" })
    hostGot("c1", "a")
    tick()
    expect(submitted.map((o) => o.sha256)).toEqual(["a", "b", "b"])
    expect(status("c1")).toEqual({ state: "sent", earlier: false })
    expect(status("c2")).toEqual({ state: "sending" })
  })

  it("can't retry a take that failed to encode, as there's nothing to send", () => {
    const ticket = uploader.begin("c1")
    uploader.fail("c1", ticket, "No encoder")
    expect(status()).toEqual({ state: "failed", message: "No encoder" })
    expect(uploader.retry("c1")).toBe(false)
    expect(submitted).toEqual([])
  })

  it("marks a take failed if it isn't ready in time, and ignores its result if it turns up later", () => {
    const ticket = uploader.begin("c1")
    expect(timers.at(-1)!.ms).toBe(PREPARE_TIMEOUT_MS)
    tick()
    expect(status()).toEqual({ state: "failed", message: "Getting it ready took too long." })
    uploader.send(ticket, { clipId: "c1", sha256: "late" })
    uploader.fail("c1", ticket, "late failure")
    expect(submitted).toEqual([])
    expect(status()).toEqual({ state: "failed", message: "Getting it ready took too long." })
    // Nothing to offer again: it has to be got ready again.
    expect(uploader.retry("c1")).toBe(false)
  })

  it("doesn't time out a take that was ready in time", () => {
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "a" })
    hostGot("c1", "a")
    tick()
    expect(status()).toEqual({ state: "sent", earlier: false })
  })

  it("sends a take begun again after a timeout", () => {
    uploader.begin("c1")
    tick()
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "a" })
    expect(submitted.map((o) => o.sha256)).toEqual(["a"])
    expect(status()).toEqual({ state: "sending" })
  })

  it("shows a take the host had before this page loaded as sent earlier, and others' takes as nothing", () => {
    dubs = { c1: dub("x"), c2: dub("y", "someone-else") }
    expect(status("c1")).toEqual({ state: "sent", earlier: true })
    expect(status("c2")).toBeNull()
    expect(status("c3")).toBeNull()
  })

  it("stops resending when closed, but still sends new takes after", () => {
    uploader.send(uploader.begin("c1"), { clipId: "c1", sha256: "a" })
    uploader.close()
    tick()
    expect(submitted).toHaveLength(1)
    uploader.send(uploader.begin("c2"), { clipId: "c2", sha256: "b" })
    expect(submitted).toHaveLength(2)
  })
})
