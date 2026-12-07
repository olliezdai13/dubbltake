import { describe, expect, it } from "vitest"
import { DubDownloads, RELEASE_DELAY_MS, type DubJobRequest } from "./dub-downloads"
import type { RenderStage } from "./render-dub"

/** A video being made, finished or failed by the test. */
function fakeJob(key: string) {
  let finish!: (missingTakes?: number) => void
  let fail!: (message: string) => void
  let progress!: (stage: RenderStage, done: number) => void
  let signal!: AbortSignal
  let started = false
  const request: DubJobRequest = {
    key,
    fileName: `${key}.mp4`,
    make: (s, onProgress) => {
      started = true
      signal = s
      progress = onProgress
      return new Promise((resolve, reject) => {
        finish = (missingTakes = 0) => resolve({ file: new Blob([key]), missingTakes })
        fail = (message) => reject(new Error(message))
        s.addEventListener("abort", () => reject(new Error("aborted")))
      })
    },
  }
  return {
    request,
    finish: (missing?: number) => finish(missing),
    fail: (message: string) => fail(message),
    progress: (stage: RenderStage, done: number) => progress(stage, done),
    get started() {
      return started
    },
    get signal() {
      return signal
    },
  }
}

function store(maxAtOnce = 2) {
  const saved: string[] = []
  const revoked: string[] = []
  const timers: (() => void)[] = []
  let n = 0
  const downloads = new DubDownloads({
    maxAtOnce,
    createUrl: () => `blob:${++n}`,
    revokeUrl: (url) => revoked.push(url),
    save: (_url, fileName) => saved.push(fileName),
    later: (fn) => timers.push(fn),
  })
  return { downloads, saved, revoked, runTimers: () => timers.splice(0).forEach((fn) => fn()) }
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0))

describe("DubDownloads", () => {
  it("makes a video, reports progress, then saves it", async () => {
    const { downloads, saved } = store()
    const job = fakeJob("a")
    downloads.start(job.request)
    expect(downloads.get("a")).toEqual({ state: "making", stage: "mixing", done: 0 })
    job.progress("encoding", 0.5)
    expect(downloads.get("a")).toEqual({ state: "making", stage: "encoding", done: 0.5 })
    job.finish(1)
    await settle()
    expect(downloads.get("a")).toEqual({ state: "ready", url: "blob:1", fileName: "a.mp4", missingTakes: 1 })
    expect(saved).toEqual(["a.mp4"])
  })

  it("makes only so many at once, starting the next as one finishes", async () => {
    const { downloads } = store(1)
    const a = fakeJob("a")
    const b = fakeJob("b")
    downloads.start(a.request)
    downloads.start(b.request)
    expect(downloads.get("b")).toEqual({ state: "queued" })
    expect(b.started).toBe(false)
    a.finish()
    await settle()
    expect(b.started).toBe(true)
    expect(downloads.get("b")?.state).toBe("making")
  })

  it("asking again while it's being made changes nothing", () => {
    const { downloads } = store()
    const a = fakeJob("a")
    downloads.start(a.request)
    const making = downloads.get("a")
    downloads.start(fakeJob("a").request)
    expect(downloads.get("a")).toBe(making)
  })

  it("cancels: stops the video, and frees its turn", async () => {
    const { downloads } = store(1)
    const a = fakeJob("a")
    const b = fakeJob("b")
    downloads.start(a.request)
    downloads.start(b.request)
    downloads.cancel("a")
    expect(a.signal.aborted).toBe(true)
    expect(downloads.get("a")).toBeNull()
    await settle()
    expect(b.started).toBe(true)
  })

  it("says why one failed, and can make it again", async () => {
    const { downloads } = store()
    const a = fakeJob("a")
    downloads.start(a.request)
    a.fail("no encoder")
    await settle()
    expect(downloads.get("a")).toEqual({ state: "failed", message: "no encoder" })
    const again = fakeJob("a")
    downloads.start(again.request)
    expect(again.started).toBe(true)
  })

  it("lets go of dubs no longer listed, but finishes and saves one being made", async () => {
    const { downloads, saved, revoked, runTimers } = store()
    const done = fakeJob("done")
    const making = fakeJob("making")
    downloads.start(done.request)
    done.finish()
    await settle()
    downloads.start(making.request)
    downloads.keepOnly(new Set())
    expect(downloads.get("done")).toBeNull()
    expect(downloads.get("making")?.state).toBe("making")
    making.finish()
    await settle()
    expect(saved).toEqual(["done.mp4", "making.mp4"])
    expect(downloads.get("making")).toBeNull()
    // The files go a while later, so saves already started can finish.
    expect(revoked).toEqual([])
    runTimers()
    expect(revoked.sort()).toEqual(["blob:1", "blob:2"])
    expect(RELEASE_DELAY_MS).toBeGreaterThan(0)
  })

  it("clears everything on leaving", () => {
    const { downloads } = store()
    const a = fakeJob("a")
    downloads.start(a.request)
    downloads.clear()
    expect(a.signal.aborted).toBe(true)
    expect(downloads.get("a")).toBeNull()
  })
})
