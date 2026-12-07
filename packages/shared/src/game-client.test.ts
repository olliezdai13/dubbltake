import { describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import { GameClient, type PreparedTake } from "./game-client.js"
import { createInitialState } from "./game-state.js"
import type { Scheduler } from "./scheduler.js"
import { PREPARE_TIMEOUT_MS } from "./take-uploader.js"
import { FakeClientTransport } from "./testing/fake-client-transport.js"

const request = { name: "Sam", avatar: DEFAULT_AVATAR, playerId: "sam", key: "k", keyHash: "h" }

/** A scheduler whose timers run only when the test says so. */
function fakeClock() {
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = []
  const schedule: Scheduler = (fn, ms) => {
    const timer = { fn, ms, cancelled: false }
    timers.push(timer)
    return () => (timer.cancelled = true)
  }
  /** Runs every live timer of `ms`. */
  const run = (ms: number) => {
    for (const timer of timers.filter((t) => t.ms === ms && !t.cancelled)) {
      timer.cancelled = true
      timer.fn()
    }
  }
  return { schedule, run }
}

const take = (file = new Uint8Array([1, 2, 3])): PreparedTake => ({ file, sceneStartMs: 0, takeCount: 1, complete: true })
const hashFile = async (bytes: Uint8Array) => `hash-${bytes.join(",")}`
/** A promise to settle by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
/** Lets pending promise callbacks run. */
const settle = () => new Promise<void>((r) => (globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown }).setTimeout(r, 0))
const submittedTakes = (transport: FakeClientTransport) =>
  transport.sentLog.filter((m) => m.type === "INTENT" && m.intent.type === "SUBMIT_TAKE")

describe("GameClient", () => {
  it("shows no state until the host accepts the join, then says who we are", async () => {
    const transport = new FakeClientTransport()
    const client = new GameClient(transport)
    const views: unknown[] = []
    client.subscribe(() => views.push(client.getView()))
    const joined = client.join(request)
    expect(transport.sentLog).toEqual([{ type: "INTENT", intent: { type: "JOIN_LOBBY", ...request } }])

    const state = createInitialState()
    transport.simulateIncomingMessage({ type: "STATE", state, seq: 0, hostTime: 0 })
    expect(client.getView()).toEqual({ ownId: null, state: null, scenes: new Map(), scene: null, thumbnails: new Map(), manifests: new Map(), roomClosed: false, dubs: [] })
    transport.simulateIncomingMessage({ type: "JOINED", playerId: "sam" })
    expect(await joined).toEqual({ type: "JOINED", playerId: "sam" })
    expect(client.getView()).toEqual({ ownId: "sam", state, scenes: new Map(), scene: null, thumbnails: new Map(), manifests: new Map(), roomClosed: false, dubs: [] })
    expect(views.length).toBeGreaterThan(0)
  })

  it("passes on a rejection and stays out", async () => {
    const transport = new FakeClientTransport()
    const client = new GameClient(transport)
    const joined = client.join(request)
    transport.simulateIncomingMessage({ type: "JOIN_REJECTED", reason: "in-progress" })
    expect(await joined).toEqual({ type: "JOIN_REJECTED", reason: "in-progress" })
    expect(client.getView().state).toBeNull()
  })

  it("marks a take failed if it can't be got ready, and sends nothing", async () => {
    const transport = new FakeClientTransport()
    const client = new GameClient(transport)
    await client.sendTake("c1", () => Promise.reject(new Error("encoder broke")))
    expect(client.uploadStatus("c1")).toEqual({ state: "failed", message: "encoder broke" })
    expect(transport.sentLog).toEqual([])
  })

  it("sends a take once it's encoded and hashed", async () => {
    const transport = new FakeClientTransport()
    const client = new GameClient(transport, { schedule: fakeClock().schedule, hashFile })
    await client.sendTake("c1", async () => take())
    expect(submittedTakes(transport)).toEqual([
      { type: "INTENT", intent: { type: "SUBMIT_TAKE", clipId: "c1", sha256: "hash-1,2,3", bytes: 3, sceneStartMs: 0, takeCount: 1, complete: true } },
    ])
    expect(client.uploadStatus("c1")).toEqual({ state: "sending" })
  })

  it("marks a take failed if encoding hangs, so Finish works again, and ignores a result that turns up later", async () => {
    const transport = new FakeClientTransport()
    const clock = fakeClock()
    const client = new GameClient(transport, { schedule: clock.schedule, hashFile })
    const encoding = deferred<PreparedTake>()
    const sent = client.sendTake("c1", () => encoding.promise)
    expect(client.uploadStatus("c1")).toEqual({ state: "encoding" })
    clock.run(PREPARE_TIMEOUT_MS)
    // Not encoding or sending any more, which is what Finish waits for.
    expect(client.uploadStatus("c1")).toEqual({ state: "failed", message: "Getting it ready took too long." })

    encoding.resolve(take())
    await sent
    expect(submittedTakes(transport)).toEqual([])
    expect(client.uploadStatus("c1")?.state).toBe("failed")
    expect(client.getTake("hash-1,2,3")).toBeUndefined()
  })

  it("encodes a take again when sent again after encoding timed out", async () => {
    const transport = new FakeClientTransport()
    const clock = fakeClock()
    const client = new GameClient(transport, { schedule: clock.schedule, hashFile })
    let calls = 0
    const prepare = () => (++calls === 1 ? new Promise<PreparedTake>(() => {}) : Promise.resolve(take()))
    void client.sendTake("c1", prepare)
    clock.run(PREPARE_TIMEOUT_MS)
    expect(client.uploadStatus("c1")?.state).toBe("failed")

    client.retryTake("c1")
    expect(client.uploadStatus("c1")).toEqual({ state: "encoding" })
    await settle()
    expect(calls).toBe(2)
    expect(submittedTakes(transport)).toHaveLength(1)
    expect(client.uploadStatus("c1")).toEqual({ state: "sending" })
  })

  it("times out a take whose hashing hangs", async () => {
    const transport = new FakeClientTransport()
    const clock = fakeClock()
    const client = new GameClient(transport, { schedule: clock.schedule, hashFile: () => new Promise(() => {}) })
    void client.sendTake("c1", async () => take())
    await settle()
    clock.run(PREPARE_TIMEOUT_MS)
    expect(client.uploadStatus("c1")?.state).toBe("failed")
  })

  it("sends nothing more once closed", () => {
    const transport = new FakeClientTransport()
    const client = new GameClient(transport)
    client.close()
    client.submit({ type: "SEND_CHAT", text: "hi" })
    expect(transport.sentLog).toEqual([])
  })
})
