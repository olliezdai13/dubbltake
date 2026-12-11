import { beforeEach, describe, expect, it } from "vitest"
import type { Intent } from "./actions.js"
import { DEFAULT_AVATAR, type AvatarSpec } from "./avatar.js"
import { MAX_SCENES, type Phase, type SceneStatus, type SelectedScene } from "./game-state.js"
import { HostSession, MIN_REACTION_GAP_MS } from "./host-session.js"
import { MAX_CHAT_LENGTH, MAX_NAME_LENGTH, MAX_TAKE_BYTES } from "./intent-validation.js"
import { MAX_SCENE_VOTES } from "./scene-votes.js"
import type { PeerMessage } from "./messages.js"
import { PACE_MS } from "./pace.js"
import { DUBBING_GRACE_MS, PHASE_LEAD_IN_MS, VOTE_CAST_SHOW_MS } from "./phases.js"
import { FakeHostTransport } from "./testing/fake-host-transport.js"
import { testScene } from "./testing/fixtures.js"

const intent = (i: Intent): PeerMessage => ({ type: "INTENT", intent: i })

/** A join as player `playerId`, with a key the test hashKey below matches. */
const joinIntent = (playerId: string, name: string, extra: Partial<Extract<Intent, { type: "JOIN_LOBBY" }>> = {}): Intent => ({
  type: "JOIN_LOBBY",
  name,
  avatar: FOX,
  playerId,
  key: `key-${playerId}`,
  keyHash: `hash-key-${playerId}`,
  ...extra,
})

/** A non-default avatar, so tests can tell it from the fallback. */
const FOX: AvatarSpec = { shape: "square", skin: "caramel", hair: "spikes", hairColor: "ginger", eyes: "fuming", mouth: "smirk" }

/** The host player's connection, and their id. */
const HOST = "host"
const START = 1_000_000

/** Stands in for SHA-256 (64 hex digits, from the first 32 bytes), so no test waits on real hashing. */
const fakeHash = (bytes: Uint8Array) =>
  Array.from(bytes.subarray(0, 32), (b) => b.toString(16).padStart(2, "0")).join("").padEnd(64, "0")

/** Lets pending promises finish. Everything async here is a fake promise, so one tick is enough. */
const settle = () => new Promise<void>((resolve) => (globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown }).setTimeout(resolve, 0))

/** Two roles: r1 has two lines, r2 one. */
const sceneA = testScene({ r1: ["c1", "c2"], r2: ["c3"] }, { hashChar: "a", durationMs: 60_000, title: "Scene A" })
/** One role, and the same clip id as scene A, as different scenes may have. */
const sceneB = testScene({ r1: ["c1"] }, { hashChar: "b", durationMs: 30_000, title: "Scene B" })

describe("HostSession", () => {
  let transport: FakeHostTransport
  let session: HostSession
  let now: number
  /** Timers the session has set, run by hand. */
  let timers: { fn: () => void; at: number; cancelled: boolean }[]
  /** Files each peer would serve over its file channel, by sha256. */
  let peerFiles: Map<string, Uint8Array>
  let fetches: { peerId: string; sha256: string; maxBytes: number }[]

  beforeEach(() => {
    transport = new FakeHostTransport()
    now = START
    timers = []
    peerFiles = new Map()
    fetches = []
    session = new HostSession(transport, HOST, {
      now: () => now,
      random: () => 0,
      schedule: (fn, ms) => {
        const timer = { fn, at: now + ms, cancelled: false }
        timers.push(timer)
        return () => (timer.cancelled = true)
      },
      hashKey: async (key) => `hash-${key}`,
      hashFile: async (bytes) => fakeHash(bytes),
      fetchFile: (peerId, sha256, maxBytes) => {
        fetches.push({ peerId, sha256, maxBytes })
        const bytes = peerFiles.get(sha256)
        return bytes ? Promise.resolve(bytes) : Promise.reject(new Error("unavailable"))
      },
    })
    // The host player joins on their own connection first, like anyone else.
    transport.simulateConnect(HOST)
    as(HOST, joinIntent(HOST, "Hosty"))
    transport.sentLog.length = 0
  })

  const state = () => session.getState()
  const phase = () => state().phase
  function as(peerId: string, i: Intent) {
    transport.simulateIncomingMessage(peerId, intent(i))
  }
  /** What was sent to everyone but the host player, who gets everything anyway. */
  const sent = () => transport.sentLog.filter((e) => e.peerId !== HOST)

  /** Runs the phase timer: moves the clock to it and fires it. */
  function runTimer() {
    const timer = timers.filter((t) => !t.cancelled).at(-1)
    if (!timer) throw new Error("No timer set")
    timer.cancelled = true
    now = Math.max(now, timer.at)
    timer.fn()
  }

  /** Runs phase timers until the game is in `target`. */
  function runUntil(target: Phase) {
    for (let i = 0; i < 50 && phase() !== target; i++) runTimer()
    expect(phase()).toBe(target)
  }

  /** Connects a peer and joins them under `name`, then clears the send log. */
  function joinPeer(peerId: string, name = peerId) {
    transport.simulateConnect(peerId)
    as(peerId, joinIntent(peerId, name))
    transport.sentLog.length = 0
  }

  const report = (peerId: string, sceneHash: string, status: SceneStatus) => as(peerId, { type: "REPORT_SCENE_STATUS", sceneHash, status })

  /** The host and the given peers, all with every scene. */
  function readyLobby(peers: string[] = ["p1"], settings: Record<string, unknown> = {}, scenes: SelectedScene[] = [sceneA]) {
    for (const id of peers) joinPeer(id)
    as(HOST, { type: "UPDATE_SETTINGS", settings: { mode: "collaborate", scenes, ...settings } } as Intent)
    for (const id of peers) for (const s of scenes) report(id, s.sceneHash, { state: "ready" })
    transport.sentLog.length = 0
  }

  const start = () => as(HOST, { type: "START_GAME" })
  const ballot = (peerId: string, roleIds: string[], done = true) => as(peerId, { type: "CAST_VOTE", ballot: { roleIds, done } })
  const holderOf = (roleId: string) => state().cast.find((c) => c.roleId === roleId)?.playerId

  describe("joining", () => {
    it("starts with the host as the only player, with their avatar", () => {
      expect(state().players).toEqual([
        { id: HOST, name: "Hosty", avatar: FOX, isHost: true, connected: true, keyHash: null, scenes: {} },
      ])
    })

    it("lets nobody in before the host player, and makes only the host's connection the host", () => {
      const t = new FakeHostTransport()
      const room = new HostSession(t, "host-peer")
      t.simulateConnect("early")
      t.simulateIncomingMessage("early", intent(joinIntent("early", "Early")))
      expect(t.sentLog.map((e) => e.message)).toContainEqual({ type: "JOIN_REJECTED", reason: "invalid" })
      t.simulateConnect("host-peer")
      t.simulateIncomingMessage("host-peer", intent(joinIntent("h", "Hosty")))
      t.simulateIncomingMessage("early", intent(joinIntent("early", "Early")))
      expect(room.getState().players.map((p) => [p.id, p.isHost])).toEqual([
        ["h", true],
        ["early", false],
      ])
    })

    it("never lets anyone else take the host's seat", () => {
      transport.simulateConnect("p1")
      transport.sentLog.length = 0
      as("p1", joinIntent(HOST, "Sneaky"))
      expect(sent().map((e) => e.message)).toEqual([{ type: "JOIN_REJECTED", reason: "not-recognized" }])
    })

    it("sends a full snapshot to a peer when it connects, and again on request", () => {
      transport.simulateConnect("p1")
      expect(sent()).toEqual([{ peerId: "p1", message: { type: "STATE", state: state(), seq: 1, hostTime: START } }])
      transport.sentLog.length = 0
      transport.simulateIncomingMessage("p1", { type: "RESYNC_REQUEST" })
      expect(sent().map((e) => e.message.type)).toEqual(["STATE"])
    })

    it("adds a joining peer as a player with their avatar, and gives an unknown avatar the default", () => {
      joinPeer("p1", "Sam")
      transport.simulateConnect("p2")
      as("p2", joinIntent("p2", "Kim", { avatar: "<script>" }))
      transport.simulateConnect("p3")
      as("p3", joinIntent("p3", "Lou", { avatar: { ...FOX, hair: "<svg onload=x>", mouth: 7, extra: "drop me" } }))
      expect(state().players.slice(1).map((p) => [p.name, p.avatar, p.keyHash])).toEqual([
        ["Sam", FOX, "hash-key-p1"],
        ["Kim", DEFAULT_AVATAR, "hash-key-p2"],
        ["Lou", { ...FOX, hair: DEFAULT_AVATAR.hair, mouth: DEFAULT_AVATAR.mouth }, "hash-key-p3"],
      ])
      expect(sent()).toContainEqual({ peerId: "p2", message: { type: "JOINED", playerId: "p2" } })
    })

    it("rejects joining twice, empty names and overlong names", () => {
      joinPeer("p1", "Sam")
      as("p1", joinIntent("other", "Again"))
      transport.simulateConnect("p2")
      as("p2", joinIntent("p2", "   "))
      transport.simulateConnect("p3")
      as("p3", joinIntent("p3", "x".repeat(MAX_NAME_LENGTH + 1)))
      expect(state().players.map((p) => p.id)).toEqual([HOST, "p1"])
    })

    it("removes a player who disconnects in the lobby", () => {
      joinPeer("p1")
      transport.simulateDisconnect("p1")
      expect(state().players.map((p) => p.id)).toEqual([HOST])
    })

    it("tags chat with the sender, and drops empty, overlong or malformed chat", () => {
      joinPeer("p1", "Sam")
      as("p1", { type: "SEND_CHAT", text: "  hi  " })
      as("p1", { type: "SEND_CHAT", text: "" })
      as("p1", { type: "SEND_CHAT", text: "x".repeat(MAX_CHAT_LENGTH + 1) })
      as("p1", { type: "SEND_CHAT", text: 5 } as unknown as Intent)
      expect(state().chat).toEqual([{ id: 1, senderId: "p1", senderName: "Sam", text: "hi", sentAt: START }])
    })
  })

  describe("scene votes", () => {
    const hash = (c: string) => c.repeat(64)
    const vote = (peerId: string, c: string, on = true) => as(peerId, { type: "VOTE_SCENE", sceneHash: hash(c), vote: on })

    it("records players' votes, in order, and lets them take one back", () => {
      joinPeer("p1")
      joinPeer("p2")
      vote("p1", "a")
      vote("p2", "a")
      expect(state().sceneVotes).toEqual({ [hash("a")]: ["p1", "p2"] })
      vote("p1", "a", false)
      expect(state().sceneVotes).toEqual({ [hash("a")]: ["p2"] })
    })

    it(`allows ${MAX_SCENE_VOTES} votes each, and none from the host or for a bad hash`, () => {
      joinPeer("p1")
      for (const c of "abcd") vote("p1", c)
      expect(Object.keys(state().sceneVotes)).toHaveLength(MAX_SCENE_VOTES)
      vote(HOST, "e")
      as("p1", { type: "VOTE_SCENE", sceneHash: "not-a-hash", vote: false })
      expect(Object.keys(state().sceneVotes)).toHaveLength(MAX_SCENE_VOTES)
      expect(state().sceneVotes[hash("e")]).toBeUndefined()
    })

    it("drops a leaving player's votes, and clears every vote when a game starts", () => {
      readyLobby(["p1", "p2"])
      vote("p1", "a")
      vote("p2", "b")
      as("p1", { type: "LEAVE_ROOM" })
      expect(state().sceneVotes).toEqual({ [hash("b")]: ["p2"] })
      start()
      expect(state().sceneVotes).toEqual({})
      vote("p2", "c")
      expect(state().sceneVotes).toEqual({})
    })
  })

  describe("lobby settings and scenes", () => {
    const statuses = () => state().players.map((p) => p.scenes)

    it("lets the host add, reorder and remove scenes, which the host already has", () => {
      joinPeer("p1")
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA, sceneB] } })
      expect(state().settings.scenes.map((s) => s.title)).toEqual(["Scene A", "Scene B"])
      expect(statuses()[0]).toEqual({ [sceneA.sceneHash]: { state: "ready" }, [sceneB.sceneHash]: { state: "ready" } })
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneB, sceneA] } })
      expect(state().settings.scenes.map((s) => s.title)).toEqual(["Scene B", "Scene A"])
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA] } })
      expect(state().settings.scenes.map((s) => s.title)).toEqual(["Scene A"])
    })

    it("takes up to MAX_SCENES scenes and refuses a longer list", () => {
      const many = [..."abcdef"].map((c) => testScene({ r1: ["c1"] }, { hashChar: c, title: `Scene ${c}` }))
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: many.slice(0, MAX_SCENES) } })
      expect(state().settings.scenes).toHaveLength(MAX_SCENES)
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: many.slice(0, MAX_SCENES + 1) } })
      expect(state().settings.scenes).toHaveLength(MAX_SCENES)
    })

    it("accepts mode, role assignment and pace settings from the host only", () => {
      joinPeer("p1")
      as("p1", { type: "UPDATE_SETTINGS", settings: { pace: "fast" } })
      expect(state().settings.pace).toBe("normal")
      as(HOST, { type: "UPDATE_SETTINGS", settings: { mode: "collaborate", roleAssignment: "random", pace: "fast", dubbingTime: "relaxed" } })
      expect(state().settings).toMatchObject({ mode: "collaborate", roleAssignment: "random", pace: "fast", dubbingTime: "relaxed" })
    })

    it("switches from Solo to Collaborate when a 2nd player joins, and back to Solo when alone again", () => {
      expect(state().settings).toMatchObject({ mode: "solo", dubbingTime: "unlimited" })
      joinPeer("p1")
      expect(state().settings).toMatchObject({ mode: "collaborate", dubbingTime: "normal" })
      transport.simulateDisconnect("p1")
      expect(state().settings).toMatchObject({ mode: "solo", dubbingTime: "unlimited" })
      joinPeer("p2")
      expect(state().settings).toMatchObject({ mode: "collaborate", dubbingTime: "normal" })
      as("p2", { type: "LEAVE_ROOM" })
      expect(state().settings).toMatchObject({ mode: "solo", dubbingTime: "unlimited" })
    })

    it("rejects a mode that doesn't fit the room's player count", () => {
      // Alone: Collaborate doesn't fit.
      const beforeAlone = state()
      as(HOST, { type: "UPDATE_SETTINGS", settings: { mode: "collaborate", pace: "fast" } })
      expect(state()).toBe(beforeAlone)
      expect(transport.sentLog).toEqual([])

      // Two players: Solo doesn't fit.
      joinPeer("p1")
      const beforeGroup = state()
      as(HOST, { type: "UPDATE_SETTINGS", settings: { mode: "solo", pace: "fast" } })
      expect(state()).toBe(beforeGroup)
      expect(transport.sentLog).toEqual([])
    })

    it("rejects a change with any invalid field", () => {
      const before = state().settings
      const bad: Record<string, unknown>[] = [
        { mode: "versus" },
        { mode: "chess" },
        { pace: "ludicrous" },
        { dubbingTime: 3 },
        { roleAssignment: "auction" },
        { scenes: [sceneA, sceneA] },
        { scenes: [{ ...sceneA, sceneHash: "nope" }] },
        { scenes: [{ ...sceneA, roles: [] }] },
        { scenes: [{ ...sceneA, lineMs: { c1: 1000 } }] },
        { scenes: [{ ...sceneA, lineMs: { ...sceneA.lineMs, c1: -5 } }] },
        { scenes: [{ ...sceneA, durationMs: 0 }] },
        { scenes: sceneA },
        { pace: "fast", mode: "team-versus" },
      ]
      for (const settings of bad) as(HOST, { type: "UPDATE_SETTINGS", settings } as Intent)
      expect(state().settings).toBe(before)
    })

    it("tracks each player's progress per scene, rounding and clamping percentages", () => {
      joinPeer("p1")
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA, sceneB] } })
      report("p1", sceneA.sceneHash, { state: "downloading", percent: 140.2 })
      report("p1", sceneB.sceneHash, { state: "downloading", percent: 33.3 })
      expect(statuses()[1]).toEqual({
        [sceneA.sceneHash]: { state: "downloading", percent: 100 },
        [sceneB.sceneHash]: { state: "downloading", percent: 33 },
      })
    })

    it("ignores reports about a removed scene, from the host, malformed ones, or that change nothing", () => {
      joinPeer("p1")
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA] } })
      const seq = transport.sentLog.length
      report("p1", sceneB.sceneHash, { state: "ready" })
      report(HOST, sceneA.sceneHash, { state: "failed" })
      report("p1", sceneA.sceneHash, { state: "bogus" } as unknown as SceneStatus)
      expect(transport.sentLog.length).toBe(seq)
      report("p1", sceneA.sceneHash, { state: "ready" })
      report("p1", sceneA.sceneHash, { state: "ready" })
      expect(transport.sentLog.length).toBe(seq + 2)
    })

    it("forgets a removed scene's status, so adding it back starts over", () => {
      readyLobby(["p1"], {}, [sceneA])
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [] } })
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA] } })
      expect(statuses()[1]).toEqual({})
    })

    it("starts only once there are enough players and everyone has every scene", () => {
      // No scenes yet.
      start()
      expect(phase()).toBe("lobby")
      joinPeer("p1")
      as(HOST, { type: "UPDATE_SETTINGS", settings: { scenes: [sceneA, sceneB] } })
      report("p1", sceneA.sceneHash, { state: "ready" })
      start()
      expect(phase()).toBe("lobby")
      as("p1", { type: "START_GAME" })
      report("p1", sceneB.sceneHash, { state: "ready" })
      as("p1", { type: "START_GAME" })
      expect(phase()).toBe("lobby")
      // Too many players for Collaborate.
      const extra = ["p2", "p3", "p4", "p5", "p6", "p7", "p8"]
      for (const id of extra) {
        joinPeer(id)
        for (const s of [sceneA, sceneB]) report(id, s.sceneHash, { state: "ready" })
      }
      start()
      expect(phase()).toBe("lobby")
      as("p8", { type: "LEAVE_ROOM" })
      start()
      expect(phase()).toBe("watching")
    })

    it("locks the settings and turns away new players once the game starts", () => {
      readyLobby()
      start()
      as(HOST, { type: "UPDATE_SETTINGS", settings: { pace: "fast" } })
      expect(state().settings.pace).toBe("normal")
      transport.simulateConnect("late")
      as("late", joinIntent("late", "Late"))
      expect(sent()).toContainEqual({ peerId: "late", message: { type: "JOIN_REJECTED", reason: "in-progress" } })
    })
  })

  describe("a round", () => {
    it("watches the scene after the curtains, then moves on to role selection when it ends", () => {
      readyLobby()
      start()
      const startsAt = START + PHASE_LEAD_IN_MS.watching
      expect(state().phaseTiming).toEqual({ enteredAt: START, startsAt, endsAt: startsAt + sceneA.durationMs })
      runTimer()
      expect(now).toBe(startsAt + sceneA.durationMs)
      expect(phase()).toBe("role-selection")
    })

    it("skips the rest of the watch-along once every connected player wants to", () => {
      readyLobby(["p1", "p2"])
      start()
      as(HOST, { type: "VOTE_SKIP_WATCH", skip: true })
      as("p1", { type: "VOTE_SKIP_WATCH", skip: true })
      as("p1", { type: "VOTE_SKIP_WATCH", skip: "yes" } as unknown as Intent)
      expect(phase()).toBe("watching")
      // A drop can be what tips it.
      transport.simulateDisconnect("p2")
      expect(phase()).toBe("role-selection")
    })

    it("ends the role vote once every connected player locks in, and casts from the ballots", () => {
      readyLobby(["p1"])
      start()
      runTimer()
      ballot(HOST, ["r2"])
      ballot("p1", ["r1"], false)
      expect(phase()).toBe("role-selection")
      ballot("p1", ["r1"])
      // The vote closes and the cast shows for a moment before dubbing.
      expect(phase()).toBe("role-selection")
      expect(state().roleVote?.closed).toBe(true)
      expect(state().phaseTiming.endsAt).toBe(now + VOTE_CAST_SHOW_MS)
      expect([holderOf("r1"), holderOf("r2")]).toEqual(["p1", HOST])
      runTimer()
      expect(phase()).toBe("dubbing")
      expect([holderOf("r1"), holderOf("r2")]).toEqual(["p1", HOST])
    })

    it("ignores ballots sent after the role vote closes", () => {
      readyLobby(["p1"])
      start()
      runTimer()
      ballot(HOST, ["r2"])
      ballot("p1", ["r1"])
      expect(state().roleVote?.closed).toBe(true)
      const closed = state()
      ballot("p1", ["r2"], false)
      expect(state()).toBe(closed)
    })

    it("still moves on to dubbing when a player drops while the cast shows", () => {
      readyLobby(["p1"])
      start()
      runTimer()
      ballot(HOST, ["r2"])
      ballot("p1", ["r1"])
      transport.simulateDisconnect("p1")
      expect(phase()).toBe("role-selection")
      runTimer()
      expect(phase()).toBe("dubbing")
      // Their role stays theirs, for when they re-join.
      expect(holderOf("r1")).toBe("p1")
    })

    it("counts every ballot as it stands when time runs out, and deals unpicked roles", () => {
      readyLobby(["p1"])
      start()
      runTimer()
      ballot(HOST, ["r1", "r2"], false)
      runTimer()
      expect(phase()).toBe("role-selection")
      expect(state().roleVote?.closed).toBe(true)
      // The host picked both, but p1 picked nothing and gets one: nobody spectates with enough roles.
      expect(new Set(state().cast.map((c) => c.playerId))).toEqual(new Set([HOST, "p1"]))
      expect(state().spectators).toEqual([])
    })

    it("rejects ballots naming unknown or repeated roles, without a done flag, or outside role selection", () => {
      readyLobby(["p1"])
      start()
      ballot("p1", ["r1"])
      runTimer()
      for (const b of [{ roleIds: ["zz"], done: true }, { roleIds: ["r1", "r1"], done: true }, { roleIds: ["r1"] }]) {
        as("p1", { type: "CAST_VOTE", ballot: b } as unknown as Intent)
      }
      expect(state().roleVote?.ballots).toEqual({})
    })

    it("with random roles, deals them as role selection starts, then moves on after showing them", () => {
      readyLobby(["p1", "p2"], { roleAssignment: "random" })
      start()
      runTimer()
      expect(phase()).toBe("role-selection")
      expect(state().roleVote).toBeNull()
      expect(state().cast).toHaveLength(2)
      expect(state().spectators).toHaveLength(1)
      // Locking in means nothing here.
      ballot(HOST, ["r1"])
      runTimer()
      expect(phase()).toBe("dubbing")
    })

    it("gives a grace period past the dubbing deadline for takes on their way", () => {
      readyLobby(["p1"], { roleAssignment: "random" })
      start()
      runUntil("dubbing")
      const { endsAt } = state().phaseTiming
      runTimer()
      expect(now).toBe(endsAt! + DUBBING_GRACE_MS)
      expect(phase()).toBe("reveal")
    })

    it("ends dubbing early once every connected dubber is done", () => {
      readyLobby(["p1"], { roleAssignment: "random" })
      start()
      runUntil("dubbing")
      as("p1", { type: "SET_DONE_DUBBING" })
      as("p1", { type: "SET_DONE_DUBBING" })
      expect(state().dubbing?.done).toEqual(["p1"])
      expect(phase()).toBe("dubbing")
      as(HOST, { type: "SET_DONE_DUBBING" })
      expect(phase()).toBe("reveal")
    })

    it("doesn't wait for a dubber who drops or leaves, and ignores spectators saying they're done", () => {
      readyLobby(["p1", "p2"], { roleAssignment: "random" })
      start()
      runUntil("dubbing")
      const [spectator] = state().spectators
      const dubbers = state().cast.map((c) => c.playerId)
      as(spectator, { type: "SET_DONE_DUBBING" })
      expect(state().dubbing?.done).toEqual([])
      as(dubbers[0], { type: "SET_DONE_DUBBING" })
      if (dubbers[1] === HOST) as(HOST, { type: "SET_DONE_DUBBING" })
      else as(dubbers[1], { type: "LEAVE_ROOM" })
      expect(phase()).toBe("reveal")
    })

    it("plays the reveal after the curtains, with reactions, then opens the vote", () => {
      readyLobby(["p1"], { roleAssignment: "random" })
      start()
      runUntil("reveal")
      expect(state().reveal?.playback.startsAt).toBe(now + PHASE_LEAD_IN_MS.watching)
      as("p1", { type: "SEND_REACTION", emoji: "😂" })
      as("p1", { type: "SEND_REACTION", emoji: "🔥" })
      as("p1", { type: "SEND_REACTION", emoji: "🍕" })
      now += MIN_REACTION_GAP_MS
      as("p1", { type: "SEND_REACTION", emoji: "🔥" })
      expect(state().reveal?.reactions.map((r) => r.emoji)).toEqual(["😂", "🔥"])
      runTimer()
      expect(phase()).toBe("voting")
    })

    it("takes a vote for someone else (no skips), ends once everyone has voted, and scores the round", () => {
      readyLobby(["p1", "p2"], { roleAssignment: "random" })
      start()
      runUntil("voting")
      const [spectator] = state().spectators
      const [d1, d2] = state().cast.map((c) => c.playerId)
      as(d1, { type: "CAST_ROUND_VOTE", candidateId: d1 })
      as(d1, { type: "CAST_ROUND_VOTE", candidateId: "nobody" })
      expect(state().vote?.ballots).toEqual({})
      as(d1, { type: "CAST_ROUND_VOTE", candidateId: d2 })
      // Only running out of time skips: a skip intent is ignored.
      as(d2, { type: "CAST_ROUND_VOTE", candidateId: null as unknown as string })
      expect(state().vote?.ballots).toEqual({ [d1]: d2 })
      as(spectator, { type: "CAST_ROUND_VOTE", candidateId: d2 })
      expect(phase()).toBe("voting")
      as(d2, { type: "CAST_ROUND_VOTE", candidateId: d1 })
      expect(phase()).toBe("round-results")
      expect(state().rounds[0].points[d2]).toBe(500)
      expect(state().rounds[0].points[d1]).toBeLessThan(500)
      expect(state().phaseTiming.endsAt).toBe(now + PHASE_LEAD_IN_MS.voting + PACE_MS.roundResults.normal)
    })
  })

  describe("a game", () => {
    it("plays every scene in order, keeping scores and rotating spectators, then the final results and the lobby", () => {
      readyLobby(["p1", "p2"], { roleAssignment: "random" }, [sceneB, { ...sceneB, sceneHash: "c".repeat(64) }])
      start()
      const spectated: string[] = []
      for (const round of [0, 1]) {
        runUntil("role-selection")
        expect(state().roundIndex).toBe(round)
        spectated.push(...state().spectators)
        runUntil("round-results")
      }
      // One role, three players: two sit out each round, and nobody twice before all have once.
      expect(new Set(spectated).size).toBe(3)
      expect(state().sitOuts).toEqual(Object.fromEntries([HOST, "p1", "p2"].map((id) => [id, spectated.filter((s) => s === id).length])))
      runTimer()
      expect(phase()).toBe("final-results")
      expect(state().rounds).toHaveLength(2)
      runTimer()
      expect(phase()).toBe("lobby")
      expect(state().rounds).toEqual([])
      expect(state().scores).toEqual({})
    })

    it("goes back to the lobby early once every connected player is ready", () => {
      readyLobby(["p1", "p2"], { roleAssignment: "random" }, [sceneB])
      start()
      runUntil("final-results")
      as(HOST, { type: "SET_READY", ready: true })
      as("p1", { type: "SET_READY", ready: true })
      as("p1", { type: "SET_READY", ready: false })
      as("p1", { type: "SET_READY", ready: true })
      expect(phase()).toBe("final-results")
      transport.simulateDisconnect("p2")
      expect(phase()).toBe("lobby")
      // Players who dropped are gone in the lobby.
      expect(state().players.map((p) => p.id)).toEqual([HOST, "p1"])
    })

    it("lets the host send everyone back to the lobby at any point, and nobody else", () => {
      readyLobby(["p1"], { roleAssignment: "random" })
      start()
      runUntil("dubbing")
      as("p1", { type: "RETURN_TO_LOBBY" })
      expect(phase()).toBe("dubbing")
      as(HOST, { type: "RETURN_TO_LOBBY" })
      expect(phase()).toBe("lobby")
      expect(state().cast).toEqual([])
      // The old phase's timer is gone.
      expect(timers.every((t) => t.cancelled)).toBe(true)
      expect(state().settings.scenes).toEqual([sceneA])
    })
  })

  describe("takes", () => {
    /** Host and p1, cast at random, now dubbing. Returns a clip of p1's. */
    function dubbing(scenes: SelectedScene[] = [sceneA]) {
      readyLobby(["p1"], { roleAssignment: "random" }, scenes)
      start()
      runUntil("dubbing")
      const scene = scenes[state().roundIndex]
      const role = state().cast.find((c) => c.playerId === "p1")!.roleId
      return scene.roles.find((r) => r.id === role)!.clipIds[0]
    }

    /** A take file p1's browser holds, and the intent offering it. */
    function take(clipId: string, fill: number, extra: Record<string, unknown> = {}) {
      const bytes = new Uint8Array(100).fill(fill)
      const sha256 = fakeHash(bytes)
      peerFiles.set(sha256, bytes)
      return { bytes, sha256, intent: { type: "SUBMIT_TAKE", clipId, sha256, bytes: 100, sceneStartMs: 1500, takeCount: 1, complete: true, ...extra } as Intent }
    }

    it("fetches a take of the player's line from them, checks it and records it", async () => {
      const clip = dubbing()
      const t = take(clip, 1)
      as("p1", t.intent)
      await settle()
      expect(fetches).toEqual([{ peerId: "p1", sha256: t.sha256, maxBytes: 100 }])
      expect(state().dubs[clip]).toEqual({ playerId: "p1", sha256: t.sha256, bytes: 100, sceneStartMs: 1500, takeCount: 1, complete: true })
      expect(session.getTakeFile(t.sha256)).toEqual(t.bytes)
    })

    it("turns away takes of someone else's line, malformed takes, and files that don't match", async () => {
      dubbing()
      const hostClip = sceneA.roles.find((r) => r.id === state().cast.find((c) => c.playerId === HOST)!.roleId)!.clipIds[0]
      const p1Clip = sceneA.roles.find((r) => r.id === state().cast.find((c) => c.playerId === "p1")!.roleId)!.clipIds[0]
      as("p1", take(hostClip, 1).intent)
      as("p1", take(p1Clip, 2, { bytes: MAX_TAKE_BYTES + 1 }).intent)
      as("p1", take(p1Clip, 3, { sceneStartMs: sceneA.durationMs + 1 }).intent)
      const mismatched = take(p1Clip, 4)
      peerFiles.set(mismatched.sha256, new Uint8Array(100).fill(5))
      as("p1", mismatched.intent)
      await settle()
      expect(state().dubs).toEqual({})
    })

    it("replaces a re-recorded take and drops the old file", async () => {
      const clip = dubbing()
      const first = take(clip, 1)
      const second = take(clip, 2, { takeCount: 2 })
      as("p1", first.intent)
      await settle()
      as("p1", second.intent)
      await settle()
      expect(state().dubs[clip].sha256).toBe(second.sha256)
      expect(session.getTakeFile(first.sha256)).toBeUndefined()
    })

    it("keeps takes from earlier rounds until the game ends", async () => {
      const again = { ...sceneA, sceneHash: "c".repeat(64) }
      const clip = dubbing([sceneA, again])
      const first = take(clip, 1)
      as("p1", first.intent)
      await settle()
      runUntil("round-results")
      expect(state().rounds[0].dubs[clip].sha256).toBe(first.sha256)
      runUntil("dubbing")
      expect(state().dubs).toEqual({})
      const role = state().cast.find((c) => c.playerId === "p1")!.roleId
      const second = take(again.roles.find((r) => r.id === role)!.clipIds[0], 2)
      as("p1", second.intent)
      await settle()
      // Round one's take is still there, for downloads.
      expect(session.getTakeFile(first.sha256)).toEqual(first.bytes)
      expect(session.getTakeFile(second.sha256)).toEqual(second.bytes)
      as(HOST, { type: "RETURN_TO_LOBBY" })
      expect(session.getTakeFile(first.sha256)).toBeUndefined()
    })

    it("turns away takes once dubbing is over", async () => {
      const clip = dubbing()
      runTimer()
      as("p1", take(clip, 1).intent)
      await settle()
      expect(fetches).toEqual([])
    })
  })

  describe("leaving and re-joining", () => {
    /** p1 joins, the game starts with random roles, and p1 drops. */
    function dropMidGame() {
      readyLobby(["p1", "p2"], { roleAssignment: "random" })
      start()
      runUntil("dubbing")
      transport.simulateDisconnect("p1")
      transport.simulateConnect("tab-2")
      transport.sentLog.length = 0
    }
    const p1 = () => state().players.find((p) => p.id === "p1")

    it("brings a dropped player back on a new connection, keeping their cast, under a new name and avatar", async () => {
      dropMidGame()
      const cast = state().cast
      expect(p1()?.connected).toBe(false)
      as("tab-2", joinIntent("p1", "Sammy", { avatar: { ...FOX, eyes: "googly" } }))
      await settle()
      expect(p1()).toMatchObject({ connected: true, name: "Sammy", avatar: { ...FOX, eyes: "googly" } })
      expect(state().cast).toBe(cast)
      expect(session.playerIdOf("tab-2")).toBe("p1")
    })

    it("sanitizes the avatar a returning player comes back with", async () => {
      dropMidGame()
      as("tab-2", joinIntent("p1", "Sam", { avatar: "🐙" }))
      await settle()
      expect(p1()).toMatchObject({ connected: true, avatar: DEFAULT_AVATAR })
    })

    it("doesn't change the state when a still-connected player re-joins with an equal avatar", async () => {
      dropMidGame()
      as("tab-2", joinIntent("p1", "Sam"))
      await settle()
      const before = state()
      transport.simulateConnect("tab-3")
      // A new object with the same ids: compared by value, not by reference.
      as("tab-3", joinIntent("p1", "Sam", { avatar: { ...FOX } }))
      await settle()
      expect(session.playerIdOf("tab-3")).toBe("p1")
      expect(state()).toBe(before)
    })

    it("rejects a re-join with the wrong key", async () => {
      dropMidGame()
      as("tab-2", joinIntent("p1", "Sam", { key: "wrong" }))
      await settle()
      expect(sent()).toContainEqual({ peerId: "tab-2", message: { type: "JOIN_REJECTED", reason: "not-recognized" } })
      expect(p1()?.connected).toBe(false)
    })

    it("removes a player who leaves on purpose mid-game, and they can't come back", async () => {
      dropMidGame()
      as("tab-2", joinIntent("p1", "Sam"))
      await settle()
      as("tab-2", { type: "LEAVE_ROOM" })
      expect(p1()).toBeUndefined()
      transport.simulateConnect("tab-3")
      as("tab-3", joinIntent("p1", "Sam"))
      await settle()
      expect(sent()).toContainEqual({ peerId: "tab-3", message: { type: "JOIN_REJECTED", reason: "in-progress" } })
    })

    it("ignores the host trying to leave, as the host closes the room instead", () => {
      as(HOST, { type: "LEAVE_ROOM" })
      expect(state().players.map((p) => p.id)).toEqual([HOST])
    })
  })
})
