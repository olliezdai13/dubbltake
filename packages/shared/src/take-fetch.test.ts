import { describe, expect, it } from "vitest"
import type { DubRef } from "./game-state.js"
import type { Scheduler } from "./scheduler.js"
import { TAKE_FETCH_ATTEMPTS, TAKE_RETRY_FIRST_MS, TakeFetcher } from "./take-fetch.js"

const dub = (sha256: string, playerId = "p1"): DubRef => ({
  playerId,
  sha256,
  bytes: 3,
  sceneStartMs: 0,
  takeCount: 1,
  complete: true,
})

/** A host whose files are fetched on demand, each fetch held until released. */
function setup(local: Record<string, Uint8Array> = {}) {
  const hostFiles = new Map<string, Uint8Array>()
  const pending: { sha256: string; maxBytes: number; resolve: () => void; reject: () => void }[] = []
  const timers: { fn: () => void; ms: number }[] = []
  const schedule: Scheduler = (fn, ms) => {
    const timer = { fn, ms }
    timers.push(timer)
    return () => timers.splice(timers.indexOf(timer), 1)
  }
  let changes = 0
  const fetcher = new TakeFetcher({
    fetchFile: (sha256, maxBytes) =>
      new Promise((resolve, reject) =>
        pending.push({
          sha256,
          maxBytes,
          resolve: () => resolve(hostFiles.get(sha256)!),
          reject: () => reject(new Error("unavailable")),
        }),
      ),
    local: (sha256) => local[sha256],
    onChange: () => changes++,
    schedule,
  })
  /** Lets the fetch callbacks run. */
  const settle = () => Promise.resolve().then(() => undefined).then(() => undefined)
  return { fetcher, hostFiles, pending, timers, settle, changes: () => changes }
}

describe("TakeFetcher", () => {
  it("fetches each take the state names, once, capped at its size", async () => {
    const { fetcher, hostFiles, pending, settle, changes } = setup()
    hostFiles.set("a", Uint8Array.of(1, 2, 3))
    const dubs = { c1: dub("a") }
    fetcher.sync(dubs)
    fetcher.sync(dubs)
    expect(pending.map((p) => [p.sha256, p.maxBytes])).toEqual([["a", 3]])
    expect(fetcher.progress(dubs)).toEqual({ have: 0, lost: 0, total: 1 })

    pending[0].resolve()
    await settle()
    expect(fetcher.get("a")).toEqual(Uint8Array.of(1, 2, 3))
    expect(fetcher.progress(dubs)).toEqual({ have: 1, lost: 0, total: 1 })
    expect(changes()).toBe(1)
  })

  it("doesn't fetch takes this player already has", () => {
    const own = Uint8Array.of(9, 9, 9)
    const { fetcher, pending } = setup({ mine: own })
    const dubs = { c1: dub("mine"), c2: dub("theirs", "p2") }
    fetcher.sync(dubs)
    expect(pending.map((p) => p.sha256)).toEqual(["theirs"])
    expect(fetcher.get("mine")).toBe(own)
    expect(fetcher.progress(dubs)).toEqual({ have: 1, lost: 0, total: 2 })
  })

  it("drops a take the state no longer names, and ignores one replaced on its way", async () => {
    const { fetcher, hostFiles, pending, settle } = setup()
    hostFiles.set("old", Uint8Array.of(1, 1, 1))
    hostFiles.set("older", Uint8Array.of(2, 2, 2))
    fetcher.sync({ c1: dub("old") })
    pending[0].resolve()
    await settle()
    expect(fetcher.get("old")).toBeDefined()

    // A re-record replaces it, then a third take replaces that before it arrives.
    fetcher.sync({ c1: dub("older") })
    expect(fetcher.get("old")).toBeUndefined()
    fetcher.sync({ c1: dub("newest") })
    pending[1].resolve()
    await settle()
    expect(fetcher.get("older")).toBeUndefined()

    // A new round.
    fetcher.sync({})
    expect(fetcher.progress({})).toEqual({ have: 0, lost: 0, total: 0 })
  })

  it("tries a failed fetch again later, waiting twice as long each time", async () => {
    const { fetcher, hostFiles, pending, timers, settle } = setup()
    hostFiles.set("a", Uint8Array.of(1, 2, 3))
    const dubs = { c1: dub("a") }
    fetcher.sync(dubs)
    const waits: number[] = []
    for (let i = 0; i < 3; i++) {
      pending.at(-1)!.reject()
      await settle()
      expect(timers).toHaveLength(1)
      waits.push(timers[0].ms)
      // Nothing new goes out until the retry's time comes, however often the state changes.
      fetcher.sync(dubs)
      expect(pending).toHaveLength(i + 1)
      timers.shift()!.fn()
      expect(pending).toHaveLength(i + 2)
    }
    expect(waits).toEqual([TAKE_RETRY_FIRST_MS, 2 * TAKE_RETRY_FIRST_MS, 4 * TAKE_RETRY_FIRST_MS])

    pending.at(-1)!.resolve()
    await settle()
    expect(fetcher.get("a")).toEqual(Uint8Array.of(1, 2, 3))
    expect(timers).toHaveLength(0)
  })

  it("retries each failed take on its own", async () => {
    const { fetcher, hostFiles, pending, timers, settle } = setup()
    hostFiles.set("a", Uint8Array.of(1, 2, 3))
    hostFiles.set("b", Uint8Array.of(4, 5, 6))
    fetcher.sync({ c1: dub("a"), c2: dub("b") })
    pending[0].reject()
    pending[1].reject()
    await settle()
    expect(timers.map((t) => t.ms)).toEqual([TAKE_RETRY_FIRST_MS, TAKE_RETRY_FIRST_MS])

    timers.shift()!.fn()
    timers.shift()!.fn()
    expect(pending.slice(2).map((p) => p.sha256)).toEqual(["a", "b"])
    pending[2].resolve()
    pending[3].reject()
    await settle()
    expect(fetcher.get("a")).toBeDefined()
    // b failed twice, a's success doesn't reset it.
    expect(timers.map((t) => t.ms)).toEqual([2 * TAKE_RETRY_FIRST_MS])
  })

  it("gives up on a take after so many tries, and says so", async () => {
    const { fetcher, hostFiles, pending, timers, settle, changes } = setup()
    hostFiles.set("a", Uint8Array.of(1, 2, 3))
    const dubs = { c1: dub("a"), c2: dub("b", "p2") }
    fetcher.sync(dubs)
    pending[0].resolve()
    await settle()
    const before = changes()

    for (let i = 0; i < TAKE_FETCH_ATTEMPTS; i++) {
      expect(fetcher.isLost("b")).toBe(false)
      pending.at(-1)!.reject()
      await settle()
      timers.shift()?.fn()
    }
    expect(pending.filter((p) => p.sha256 === "b")).toHaveLength(TAKE_FETCH_ATTEMPTS)
    expect(timers).toHaveLength(0)
    expect(fetcher.isLost("b")).toBe(true)
    expect(fetcher.progress(dubs)).toEqual({ have: 1, lost: 1, total: 2 })
    expect(changes()).toBe(before + 1)

    // It stays given up on: later state changes don't fetch it again.
    fetcher.sync({ ...dubs })
    expect(pending).toHaveLength(1 + TAKE_FETCH_ATTEMPTS)
  })

  it("stops retrying a take that's replaced, and fetches its replacement afresh", async () => {
    const { fetcher, hostFiles, pending, timers, settle } = setup()
    hostFiles.set("new", Uint8Array.of(7, 7, 7))
    fetcher.sync({ c1: dub("old") })
    pending[0].reject()
    await settle()
    expect(timers).toHaveLength(1)

    // A re-record replaces it before the retry: the retry is cancelled, and the new take goes out now.
    fetcher.sync({ c1: dub("new") })
    expect(timers).toHaveLength(0)
    expect(pending.map((p) => p.sha256)).toEqual(["old", "new"])
    pending[1].resolve()
    await settle()
    expect(fetcher.get("new")).toBeDefined()
  })

  it("forgets a take given up on once the state stops naming it", async () => {
    const { fetcher, pending, timers, settle } = setup()
    fetcher.sync({ c1: dub("a") })
    for (let i = 0; i < TAKE_FETCH_ATTEMPTS; i++) {
      pending.at(-1)!.reject()
      await settle()
      timers.shift()?.fn()
    }
    expect(fetcher.isLost("a")).toBe(true)
    fetcher.sync({})
    expect(fetcher.isLost("a")).toBe(false)
    // Named again (the same take back in a later round), it gets a fresh set of tries.
    fetcher.sync({ c1: dub("a") })
    expect(pending).toHaveLength(TAKE_FETCH_ATTEMPTS + 1)
  })

  it("ignores a failure of a take replaced while it was on its way", async () => {
    const { fetcher, pending, timers, settle } = setup()
    fetcher.sync({ c1: dub("old") })
    fetcher.sync({ c1: dub("new") })
    pending[0].reject()
    await settle()
    expect(timers).toHaveLength(0)
  })

  it("stops and forgets everything once closed", async () => {
    const { fetcher, hostFiles, pending, timers, settle } = setup()
    hostFiles.set("a", Uint8Array.of(1, 2, 3))
    fetcher.sync({ c1: dub("a"), c2: dub("b") })
    pending[1].reject()
    await settle()
    fetcher.close()
    expect(timers).toHaveLength(0)
    pending[0].resolve()
    await settle()
    expect(fetcher.get("a")).toBeUndefined()
    fetcher.sync({ c1: dub("a") })
    expect(pending).toHaveLength(2)
  })
})
