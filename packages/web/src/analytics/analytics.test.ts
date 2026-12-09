import { beforeEach, describe, expect, it } from "vitest"
import { Analytics, ID_KEY, SETTING_KEY, type AnalyticsDeps } from "./analytics"
import { MemoryTracker } from "./memory-tracker"

class MemoryStorage {
  readonly items = new Map<string, string>()
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.items.set(key, value)
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
}

/** Lets a test finish loading the tracker when it chooses. */
function deferredLoader() {
  const tracker = new MemoryTracker()
  const ids: string[] = []
  let finish: () => void = () => {}
  let fail: () => void = () => {}
  const loadTracker = (id: string) => {
    ids.push(id)
    return new Promise<MemoryTracker>((resolve, reject) => {
      finish = () => resolve(tracker)
      fail = () => reject(new Error("blocked"))
    })
  }
  return { tracker, ids, loadTracker, finish: () => finish(), fail: () => fail() }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("analytics", () => {
  let storage: MemoryStorage
  let n: number
  const make = (deps: Partial<AnalyticsDeps> = {}) =>
    new Analytics({
      storage,
      globalPrivacyControl: false,
      loadTracker: async () => new MemoryTracker(),
      newId: () => `id-${++n}`,
      ...deps,
    })

  beforeEach(() => {
    storage = new MemoryStorage()
    n = 0
  })

  it("sends events in order once the tracker loads", async () => {
    const loader = deferredLoader()
    const a = make({ loadTracker: loader.loadTracker })
    a.track("landing_choice", { choice: "host" })
    a.track("lobby_entered", { host: true })
    expect(loader.tracker.events).toEqual([])
    loader.finish()
    await settle()
    a.track("editor_opened")
    expect(loader.tracker.names()).toEqual(["landing_choice", "lobby_entered", "editor_opened"])
    expect(loader.tracker.events[0].props).toEqual({ choice: "host" })
    expect(loader.ids).toEqual(["id-1"])
  })

  it("sends nothing and keeps no id when the build has no tracker", () => {
    const a = make({ loadTracker: null })
    a.track("editor_opened")
    expect(storage.items.has(ID_KEY)).toBe(false)
  })

  it("sends nothing and keeps no id when the browser sends Global Privacy Control", () => {
    const loader = deferredLoader()
    const a = make({ globalPrivacyControl: true, loadTracker: loader.loadTracker })
    a.track("editor_opened")
    expect(loader.ids).toEqual([])
    expect(storage.items.has(ID_KEY)).toBe(false)
    expect(a.getSetting()).toEqual({ enabled: true, blockedByBrowser: true })
  })

  it("keeps the browser's id between page loads and counts it as returning", async () => {
    const first = deferredLoader()
    const a = make({ loadTracker: first.loadTracker })
    expect(a.returning).toBe(false)
    a.track("editor_opened")
    const second = deferredLoader()
    const b = make({ loadTracker: second.loadTracker })
    expect(b.returning).toBe(true)
    b.track("editor_opened")
    expect(second.ids).toEqual(first.ids)
  })

  it("turned off: forgets the id, resets the tracker and sends nothing more, even after a reload", async () => {
    const loader = deferredLoader()
    const a = make({ loadTracker: loader.loadTracker })
    a.track("editor_opened")
    loader.finish()
    await settle()
    a.setEnabled(false)
    a.track("editor_opened")
    expect(loader.tracker.names()).toEqual(["editor_opened"])
    expect(loader.tracker.resets).toBe(1)
    expect(storage.items.has(ID_KEY)).toBe(false)
    expect(storage.items.get(SETTING_KEY)).toBe("off")

    const reloaded = deferredLoader()
    const b = make({ loadTracker: reloaded.loadTracker })
    expect(b.getSetting().enabled).toBe(false)
    expect(b.returning).toBe(false)
    b.track("editor_opened")
    expect(reloaded.ids).toEqual([])
  })

  it("turned off while the tracker is loading: the queued events are never sent", async () => {
    const loader = deferredLoader()
    const a = make({ loadTracker: loader.loadTracker })
    a.track("editor_opened")
    a.setEnabled(false)
    loader.finish()
    await settle()
    expect(loader.tracker.events).toEqual([])
  })

  it("turned back on: starts again with a new id", async () => {
    const loader = deferredLoader()
    const a = make({ loadTracker: loader.loadTracker })
    a.track("editor_opened")
    a.setEnabled(false)
    a.setEnabled(true)
    expect(storage.items.has(SETTING_KEY)).toBe(false)
    a.track("editor_opened")
    expect(loader.ids).toEqual(["id-1", "id-2"])
  })

  it("gives up quietly when the tracker can't load (an ad blocker, offline)", async () => {
    const loader = deferredLoader()
    const a = make({ loadTracker: loader.loadTracker })
    a.track("editor_opened")
    loader.fail()
    await settle()
    a.track("editor_opened")
    expect(loader.ids).toHaveLength(1)
  })

  it("tells subscribers when the setting changes, with a new snapshot", () => {
    const a = make()
    const before = a.getSetting()
    let calls = 0
    const unsubscribe = a.subscribe(() => calls++)
    a.setEnabled(false)
    a.setEnabled(false)
    expect(calls).toBe(1)
    expect(a.getSetting()).not.toBe(before)
    unsubscribe()
    a.setEnabled(true)
    expect(calls).toBe(1)
  })

  it("works without storage", () => {
    const a = make({ storage: null })
    expect(() => a.track("editor_opened")).not.toThrow()
    a.setEnabled(false)
    expect(a.getSetting().enabled).toBe(false)
  })
})

describe("analytics when the page closes", () => {
  it("sends a leaving event as a beacon once the tracker has loaded, and drops it before", async () => {
    const tracker = new MemoryTracker()
    let resolve: (t: MemoryTracker) => void = () => {}
    const a = new Analytics({
      storage: null,
      globalPrivacyControl: false,
      loadTracker: () => new Promise((r) => (resolve = r)),
      newId: () => "id",
    })
    a.trackLeaving("session_ended", { last_place: "landing", round: 0 })
    a.track("editor_opened")
    resolve(tracker)
    await new Promise((r) => setTimeout(r, 0))
    a.trackLeaving("session_ended", { last_place: "lobby", round: 0 })
    expect(tracker.names()).toEqual(["editor_opened", "session_ended"])
    expect(tracker.leaving).toEqual([false, true])
  })
})

describe("analytics extras", () => {
  const make = (paused = false) => {
    const tracker = new MemoryTracker()
    const a = new Analytics({ storage: null, globalPrivacyControl: false, loadTracker: async () => tracker, newId: () => "id", paused: () => paused })
    return { a, tracker }
  }

  it("sends a once-per-page event only the first time", async () => {
    const { a, tracker } = make()
    a.trackOnce("avatar", "avatar_customised")
    a.trackOnce("avatar", "avatar_customised")
    a.trackOnce("volume", "settings_changed", { setting: "volume" })
    await new Promise((r) => setTimeout(r, 0))
    expect(tracker.names()).toEqual(["avatar_customised", "settings_changed"])
  })

  it("sends nothing while paused", async () => {
    const { a, tracker } = make(true)
    a.track("library_opened", { in_room: false, host: false })
    await new Promise((r) => setTimeout(r, 0))
    expect(tracker.events).toEqual([])
  })
})
