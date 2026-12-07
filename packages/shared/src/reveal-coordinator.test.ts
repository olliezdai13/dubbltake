import { beforeEach, describe, expect, it } from "vitest"
import type { Intent } from "./actions.js"
import { createInitialState, type GameState, type SharedPlayback } from "./game-state.js"
import type { RevealMix } from "./reveal.js"
import { RevealCoordinator, type RevealClient, type RevealEngine, type RevealOutcome } from "./reveal-coordinator.js"
import type { SceneClip } from "./scene.js"
import { testPlayer } from "./testing/fixtures.js"

const clips: SceneClip[] = [
  { id: "c1", roleId: "r1", startMs: 1000, endMs: 2000, line: "Hi" },
  { id: "c2", roleId: "r2", startMs: 3000, endMs: 4000, line: "Bye" },
]
const player = (id: string) => testPlayer(id, { isHost: id === "me" })
const dub = (playerId: string, sha256: string) => ({ playerId, sha256, bytes: 10, sceneStartMs: 0, takeCount: 1, complete: true })

/** A client whose state the test sets by hand. */
class FakeClient implements RevealClient {
  state: GameState | null = null
  readonly takes = new Map<string, Uint8Array>()
  /** Takes given up on. */
  readonly lost = new Set<string>()
  readonly sent: Intent[] = []
  clock = 0
  private readonly listeners = new Set<() => void>()
  getView() {
    return { state: this.state, ownId: "me" }
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  submit(intent: Intent) {
    this.sent.push(intent)
  }
  getTake(sha256: string) {
    return this.takes.get(sha256)
  }
  isTakeLost(sha256: string) {
    return this.lost.has(sha256)
  }
  hostNow() {
    return this.clock
  }
  set(change: Partial<GameState>) {
    this.state = { ...(this.state ?? createInitialState()), ...change }
    for (const listener of this.listeners) listener()
  }
}

class FakeEngine implements RevealEngine<string> {
  readonly prepared: RevealMix[] = []
  readonly plays: { layers: string; playback: SharedPlayback; finish: (outcome: RevealOutcome) => void }[] = []
  stops = 0
  unlocks = 0
  async prepare(mix: RevealMix, getTake: (sha256: string) => Uint8Array | undefined) {
    this.prepared.push(mix)
    const have = mix.takes.filter((t) => getTake(t.sha256)).length
    return { layers: `${have} takes`, missing: mix.takes.length - have }
  }
  play(layers: string, playback: SharedPlayback) {
    return new Promise<RevealOutcome>((finish) => this.plays.push({ layers, playback, finish }))
  }
  stop() {
    this.stops += 1
  }
  unlock() {
    this.unlocks += 1
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe("RevealCoordinator", () => {
  let client: FakeClient
  let engine: FakeEngine
  let coordinator: RevealCoordinator<string>
  let created: number

  const playback = { startsAt: 10_000, endsAt: 20_000 }

  /** Into the reveal, with Sam's take of c1 and mine of c2, playing at `playback`. */
  function reveal(extra: Partial<GameState> = {}) {
    client.set({
      phase: "reveal",
      players: [player("me"), player("sam")],
      cast: [
        { roleId: "r1", playerId: "sam" },
        { roleId: "r2", playerId: "me" },
      ],
      dubs: { c1: dub("sam", "a"), c2: dub("me", "b") },
      reveal: { playback, reactions: [] },
      ...extra,
    })
  }

  beforeEach(() => {
    client = new FakeClient()
    engine = new FakeEngine()
    created = 0
    coordinator = new RevealCoordinator(client, clips, 10_000, () => (created++, engine))
    coordinator.start()
  })

  it("does nothing before the reveal, so it doesn't compete with recording", async () => {
    client.set({ phase: "dubbing" })
    await settle()
    expect(created).toBe(0)
    expect(coordinator.view()).toEqual({ stage: "idle" })
  })

  it("shows the takes it has during the lead-in, and never tells the host anything", async () => {
    client.takes.set("b", new Uint8Array(10))
    client.clock = 7_500
    reveal()
    await settle()
    expect(coordinator.view()).toEqual({ stage: "drumroll", secondsToStart: 3, have: 1, lost: 0, total: 2 })
    expect(client.sent).toEqual([])
  })

  it("says which lines are silent because their take was given up on", async () => {
    client.takes.set("b", new Uint8Array(10))
    reveal()
    await settle()
    expect(coordinator.lostLines()).toEqual([])
    client.lost.add("a")
    client.set({})
    await settle()
    expect(coordinator.lostLines()).toEqual(["c1"])
    expect(coordinator.view()).toMatchObject({ stage: "drumroll", have: 1, lost: 1, total: 2 })
  })

  it("plays along the host's playback, through the lead-in", async () => {
    reveal({ dubs: {} })
    await settle()
    expect(engine.plays.map((p) => p.playback)).toEqual([playback])
    client.clock = 12_000
    expect(coordinator.view()).toEqual({ stage: "playing" })
    client.clock = 21_000
    expect(coordinator.view()).toEqual({ stage: "over" })
  })

  it("restarts with a take that arrives late", async () => {
    reveal()
    await settle()
    expect(engine.plays.map((p) => p.layers)).toEqual(["0 takes"])
    client.takes.set("a", new Uint8Array(10))
    client.set({})
    await settle()
    expect(engine.plays.map((p) => p.layers)).toEqual(["0 takes", "1 takes"])
    expect(engine.plays.map((p) => p.playback)).toEqual([playback, playback])
  })

  it("asks for a click when the audio is blocked, and tries again from it", async () => {
    reveal({ dubs: {} })
    await settle()
    engine.plays[0].finish("blocked")
    await settle()
    expect(coordinator.isBlocked()).toBe(true)
    coordinator.resume()
    await settle()
    expect(engine.unlocks).toBe(1)
    expect(coordinator.isBlocked()).toBe(false)
    expect(engine.plays).toHaveLength(2)
  })

  it("stops the audio when the reveal is over, and when stopped", async () => {
    reveal({ dubs: {} })
    await settle()
    client.set({ phase: "voting", reveal: null })
    expect(engine.stops).toBeGreaterThan(0)
    const stops = engine.stops
    const stop = coordinator.start()
    stop()
    expect(engine.stops).toBe(stops + 1)
  })
})
