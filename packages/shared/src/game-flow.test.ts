/**
 * Whole games, end to end, through the layer a front end uses: a HostRoom
 * (whose host player plays through its own GameClient, like everyone else) and
 * two more GameClients on an in-memory network, from the lobby through every
 * phase of two rounds, the final results and back to the lobby. The scenes and
 * every take really travel over the network's file links. After every step,
 * each client's state, rebuilt from the host's actions with the same reducer,
 * must equal the host's exactly. That's the promise the host-authoritative
 * design rests on.
 */

import { strToU8 } from "fflate"
import { beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_AVATAR } from "./avatar.js"
import { GameClient, LEAVE_GRACE_MS, type JoinRequest } from "./game-client.js"
import { MAX_SCENES, type SharedPlayback } from "./game-state.js"
import { HostRoom } from "./host-room.js"
import { hashRejoinKey } from "./host-session.js"
import { LEAD_IN_MS, MIN_DUBBING_MS } from "./pace.js"
import { DUBBING_GRACE_MS, PHASE_LEAD_IN_MS } from "./phases.js"
import type { RevealMix } from "./reveal.js"
import { RevealCoordinator, type RevealEngine } from "./reveal-coordinator.js"
import { MEDIA_TYPES, SCENE_FORMAT_VERSION, sceneDurationMs, type SceneManifest } from "./scene.js"
import { SceneCache } from "./scene-fetch.js"
import { createScenePackage, describeMediaFile, describeThumbnail, packDubbl, sha256Hex, type ScenePackage } from "./scene-package.js"
import type { Scheduler } from "./scheduler.js"
import { TAKE_FETCH_ATTEMPTS, TAKE_RETRY_FIRST_MS } from "./take-fetch.js"
import { FakeNetwork } from "./testing/fake-network.js"

const DURATION_MS = 10_000

/** A three-role scene. Different ids make different scenes, with the same clip ids. */
async function makeScene(id = "test-scene"): Promise<ScenePackage> {
  const thumb = strToU8(`thumb ${id}`)
  const media = [strToU8(`pretend video ${id} `.repeat(1000)), strToU8("pretend voice"), strToU8("pretend no-voice")]
  const manifest: SceneManifest = {
    formatVersion: SCENE_FORMAT_VERSION,
    id,
    title: `Scene ${id}`,
    media: {
      original: await describeMediaFile("original.mp4", MEDIA_TYPES.video, media[0], DURATION_MS),
      voice: await describeMediaFile("voice.opus", MEDIA_TYPES.opus, media[1], DURATION_MS),
      noVoice: await describeMediaFile("no-voice.opus", MEDIA_TYPES.opus, media[2], DURATION_MS),
    },
    thumbnail: await describeThumbnail(thumb, 480, 270, 0),
    roles: [
      { id: "jane", name: "Jane" },
      { id: "john", name: "John" },
      { id: "narrator", name: "Narrator" },
    ],
    clips: [
      { id: "c1", roleId: "jane", startMs: 1000, endMs: 2000, line: "Hello" },
      { id: "c2", roleId: "john", startMs: 2500, endMs: 3500, line: "Hi" },
      { id: "c3", roleId: "jane", startMs: 4000, endMs: 5000, line: "Bye" },
      { id: "c4", roleId: "narrator", startMs: 6000, endMs: 7000, line: "The end" },
    ],
  }
  return createScenePackage(manifest, [...media, thumb])
}

/** The host's scene cache, with files it can be told it can't serve. */
class FlakyCache extends SceneCache {
  readonly unavailable = new Set<string>()
  getFile(sha256: string): Uint8Array | undefined {
    return this.unavailable.has(sha256) ? undefined : super.getFile(sha256)
  }
}

/** A reveal engine that only notes what it's asked to do. */
class FakeEngine implements RevealEngine<RevealMix> {
  readonly plays: SharedPlayback[] = []
  missing = 0
  async prepare(mix: RevealMix, getTake: (sha256: string) => Uint8Array | undefined) {
    this.missing = mix.takes.filter((t) => !getTake(t.sha256)).length
    return { layers: mix, missing: this.missing }
  }
  play(_layers: RevealMix, playback: SharedPlayback) {
    this.plays.push(playback)
    return new Promise<"ended">(() => {})
  }
  stop() {}
  unlock() {}
}

interface Player {
  name: string
  join: JoinRequest
  client: GameClient
  engine: FakeEngine
  stopReveal: () => void
}

type Timer = { fn: () => void; ms: number; cancelled: boolean }
const fakeScheduler =
  (timers: Timer[]): Scheduler =>
  (fn, ms) => {
    const timer = { fn, ms, cancelled: false }
    timers.push(timer)
    return () => (timer.cancelled = true)
  }

describe("a whole game", () => {
  let network: FakeNetwork
  let room: HostRoom
  let hostCache: FlakyCache
  let host: Player
  let pkg: ScenePackage
  let pkg2: ScenePackage
  let clock: number
  let hostTimers: Timer[]
  let clientTimers: Timer[]
  /** The host player's client's own, kept apart from the other clients'. */
  let hostClientTimers: Timer[]

  function revealFor(client: GameClient) {
    const engine = new FakeEngine()
    const coordinator = new RevealCoordinator(client, pkg.manifest.clips, sceneDurationMs(pkg.manifest), () => engine)
    return { engine, stopReveal: coordinator.start() }
  }

  async function identity(name: string, playerId: string): Promise<JoinRequest> {
    const key = `key-${playerId}`
    return { name, avatar: DEFAULT_AVATAR, playerId, key, keyHash: await hashRejoinKey(key) }
  }

  beforeEach(async () => {
    network = new FakeNetwork()
    clock = 1_000_000
    hostTimers = []
    clientTimers = []
    hostClientTimers = []
    pkg = await makeScene()
    pkg2 = await makeScene("second-scene")
    const join = await identity("Hosty", "hosty")
    hostCache = new FlakyCache()
    room = new HostRoom(network.host, {
      host: join,
      sceneCache: hostCache,
      session: { now: () => clock, random: () => 0.3, schedule: fakeScheduler(hostTimers) },
      client: { now: () => clock, schedule: fakeScheduler(hostClientTimers) },
    })
    host = { name: "Hosty", join, client: room.client, ...revealFor(room.client) }
    await network.flush()
    // A new room starts in Solo; these games are for a group.
    await send(host, { type: "UPDATE_SETTINGS", settings: { mode: "collaborate" } })
  })

  /** Runs the host's phase timer, as if its time had come. */
  async function runPhaseTimer() {
    const timer = hostTimers.filter((t) => !t.cancelled).at(-1)
    expect(timer, "a live phase timer").toBeDefined()
    clock += timer!.ms
    timer!.cancelled = true
    timer!.fn()
    await network.flush()
  }

  async function join(name: string, playerId: string, peerId = playerId): Promise<Player> {
    const client = new GameClient(network.connect(peerId), { now: () => clock, schedule: fakeScheduler(clientTimers) })
    const request = await identity(name, playerId)
    const outcome = client.join(request)
    await network.flush()
    expect(await outcome).toEqual({ type: "JOINED", playerId })
    return { name, join: request, client, ...revealFor(client) }
  }

  /** Every client's mirror of the state, the host player's included, is exactly the host's. */
  function expectInSync(...players: Player[]) {
    for (const p of [host, ...players]) {
      expect(p.client.getView().state, `${p.name}'s state`).toEqual(room.session.getState())
    }
  }

  async function send(player: Player, intent: Parameters<GameClient["submit"]>[0]) {
    player.client.submit(intent)
    await network.flush()
  }

  async function sendTake(player: Player, clipId: string, fill: number, sceneStartMs: number) {
    const file = new Uint8Array(200).fill(fill)
    await player.client.sendTake(clipId, async () => ({ file, sceneStartMs, takeCount: fill, complete: true }))
    await network.flush()
    return sha256Hex(file)
  }

  async function skipWatch(...players: Player[]) {
    for (const p of [host, ...players]) await send(p, { type: "VOTE_SKIP_WATCH", skip: true })
  }

  const state = () => room.session.getState()
  const clipOf = (playerId: string) =>
    state().settings.scenes[state().roundIndex].roles.find((r) => state().cast.some((c) => c.roleId === r.id && c.playerId === playerId))!.clipIds[0]

  it("keeps every client in step with the host through two rounds and back to the lobby", async () => {
    // The host player is in, through their own client.
    expect(state().players.map((p) => [p.name, p.isHost, p.avatar])).toEqual([["Hosty", true, DEFAULT_AVATAR]])
    const ann = await join("Ann", "ann")
    const bob = await join("Bob", "bob")
    expectInSync(ann, bob)

    // Lobby: the host opens two scenes; everyone fetches both from the host.
    const opened = await room.openScene(packDubbl(pkg))
    await room.openScene(packDubbl(pkg2))
    // Opening the same scene again doesn't add it twice.
    await room.openScene(packDubbl(pkg))
    await network.flush()
    expect(state().settings.scenes.map((s) => s.title)).toEqual(["Scene test-scene", "Scene second-scene"])
    for (const p of state().players) {
      expect(p.scenes).toEqual({ [pkg.sceneHash]: { state: "ready" }, [pkg2.sceneHash]: { state: "ready" } })
    }
    // The host's own client has the very package the room opened: nothing was copied.
    expect(host.client.getView().scenes.get(pkg.sceneHash)).toBe(opened)
    expect([...ann.client.getView().scenes.keys()]).toEqual([pkg.sceneHash, pkg2.sceneHash])
    // Host-only controls go by isHost: Ann can't start the game.
    await send(ann, { type: "START_GAME" })
    expect(state().phase).toBe("lobby")
    await send(host, { type: "START_GAME" })
    expect(state()).toMatchObject({ phase: "watching", roundIndex: 0 })
    expect(ann.client.getView().scene?.sceneHash).toBe(pkg.sceneHash)
    expectInSync(ann, bob)

    // Everyone skips the rest of the original.
    await skipWatch(ann, bob)
    expect(state().phase).toBe("role-selection")

    // Ticks reach everyone as they're made, before anyone locks in.
    await send(ann, { type: "CAST_VOTE", ballot: { roleIds: ["jane", "john"], done: false } })
    expect(bob.client.getView().state?.roleVote?.ballots.ann).toEqual({ roleIds: ["jane", "john"], done: false })
    expectInSync(ann, bob)

    // Ann wants Jane, Bob wants John, the host the narrator. The vote ends once everyone locks in.
    await send(ann, { type: "CAST_VOTE", ballot: { roleIds: ["jane"], done: true } })
    await send(bob, { type: "CAST_VOTE", ballot: { roleIds: ["john"], done: true } })
    expect(state().phase).toBe("role-selection")
    await send(host, { type: "CAST_VOTE", ballot: { roleIds: ["narrator"], done: true } })
    // The vote closes and everyone sees the cast for a moment before dubbing.
    expect(state().phase).toBe("role-selection")
    expect(state().roleVote?.closed).toBe(true)
    expectInSync(ann, bob)
    await runPhaseTimer()
    expect(state().phase).toBe("dubbing")
    expect(state().cast).toEqual([
      { roleId: "jane", playerId: "ann" },
      { roleId: "john", playerId: "bob" },
      { roleId: "narrator", playerId: "hosty" },
    ])
    // Lines are short, so dubbing gets the minimum, after the splash.
    expect(state().phaseTiming.endsAt).toBe(clock + PHASE_LEAD_IN_MS.dubbing + MIN_DUBBING_MS)
    expectInSync(ann, bob)

    // Takes, including a re-record that replaces the first, and the host player's own.
    const annFirst = await sendTake(ann, "c1", 1, 500)
    const annRedo = await sendTake(ann, "c1", 2, 600)
    const bobTake = await sendTake(bob, "c2", 3, 2000)
    const hostTake = await sendTake(host, "c4", 4, 5800)
    expect(room.session.getTakeFile(annFirst)).toBeUndefined()
    expect(Object.fromEntries(Object.entries(state().dubs).map(([clip, d]) => [clip, d.sha256]))).toEqual({
      c1: annRedo,
      c2: bobTake,
      c4: hostTake,
    })
    for (const [p, clip] of [[ann, "c1"], [bob, "c2"], [host, "c4"]] as const) {
      expect(p.client.uploadStatus(clip), `${p.name}'s take`).toEqual({ state: "sent", earlier: false })
    }
    // Every client has fetched everyone's takes from the host as they arrived.
    for (const p of [host, ann, bob]) {
      for (const sha256 of [annRedo, bobTake, hostTake]) expect(p.client.getTake(sha256), `${p.name} has ${sha256}`).toBeDefined()
    }
    // The host player's takes cross by reference both ways.
    expect(room.session.getTakeFile(hostTake)).toBe(host.client.getTake(hostTake))
    expect(host.client.getTake(bobTake)).toBe(room.session.getTakeFile(bobTake))
    expectInSync(ann, bob)

    // The round ends once all three are done.
    await send(ann, { type: "SET_DONE_DUBBING" })
    await send(bob, { type: "SET_DONE_DUBBING" })
    expect(state().phase).toBe("dubbing")
    await send(host, { type: "SET_DONE_DUBBING" })
    expect(state().phase).toBe("reveal")

    // It plays for everyone on the host's clock after the curtains, every take already in hand.
    await network.flush()
    const playback = { startsAt: clock + PHASE_LEAD_IN_MS.watching, endsAt: clock + PHASE_LEAD_IN_MS.watching + DURATION_MS }
    expect(state().reveal?.playback).toEqual(playback)
    for (const p of [host, ann, bob]) {
      expect(p.engine.plays, `${p.name}'s reveal`).toEqual([playback])
      expect(p.engine.missing).toBe(0)
    }
    await send(ann, { type: "SEND_REACTION", emoji: "😂" })
    await send(host, { type: "SEND_REACTION", emoji: "🔥" })
    expect(state().reveal?.reactions.map((r) => [r.playerId, r.emoji])).toEqual([
      ["ann", "😂"],
      ["hosty", "🔥"],
    ])
    expectInSync(ann, bob)

    // Bob's tab reloads mid-reveal: he's back in sync from a fresh snapshot, fetches the takes again and plays along.
    bob.stopReveal()
    network.drop("bob")
    await network.flush()
    expect(state().players.find((p) => p.id === "bob")?.connected).toBe(false)
    const bobAgain = await join("Bob", "bob", "bob-2")
    await network.flush()
    expect(state().players.find((p) => p.id === "bob")?.connected).toBe(true)
    expect(bobAgain.engine.plays.at(-1)).toEqual(playback)
    // His take came back from the host, as this tab never made it.
    expect(bobAgain.client.uploadStatus("c2")).toEqual({ state: "sent", earlier: true })
    expectInSync(ann, bobAgain)

    // Once it has played, the game moves on to the vote by itself: one candidate per player.
    await runPhaseTimer()
    expect(state().phase).toBe("voting")
    expect(state().vote?.candidates.map((c) => [c.id, c.credit])).toEqual([
      ["hosty", "Narrator"],
      ["ann", "Jane"],
      ["bob", "John"],
    ])
    await send(ann, { type: "CAST_ROUND_VOTE", candidateId: "ann" })
    expect(state().vote?.ballots).toEqual({})
    await send(ann, { type: "CAST_ROUND_VOTE", candidateId: "bob" })
    await send(bobAgain, { type: "CAST_ROUND_VOTE", candidateId: "hosty" })
    expectInSync(ann, bobAgain)
    await send(host, { type: "CAST_ROUND_VOTE", candidateId: "bob" })
    expect(state().phase).toBe("round-results")
    expect(state().rounds[0]).toMatchObject({ votes: { hosty: 1, ann: 0, bob: 2 }, points: { hosty: 375, ann: 0, bob: 500 } })
    expect(state().scores).toEqual({ hosty: 375, ann: 0, bob: 500 })
    expectInSync(ann, bobAgain)

    // On to round two: a new scene, with round one's takes kept for downloads.
    await runPhaseTimer()
    expect(state()).toMatchObject({ phase: "watching", roundIndex: 1, dubs: {}, cast: [] })
    expect(ann.client.getView().scene?.sceneHash).toBe(pkg2.sceneHash)
    for (const p of [host, ann, bobAgain]) expect(p.client.getTake(bobTake), `${p.name} kept round one`).toBeDefined()
    // Every screen that offers downloads lists round one, with the scene.
    for (const p of [host, ann, bobAgain]) {
      expect(p.client.getView().dubs.map((d) => [d.roundNumber, d.scene.sceneHash, d.pkg?.sceneHash])).toEqual([[1, pkg.sceneHash, pkg.sceneHash]])
    }
    const roundOneKey = ann.client.getView().dubs[0].key
    expect(room.session.getTakeFile(annRedo)).toBeDefined()
    expectInSync(ann, bobAgain)

    // The host stops the game from anywhere: everyone is back in the lobby, and the host's state has no takes.
    await send(ann, { type: "RETURN_TO_LOBBY" })
    expect(state().phase).toBe("watching")
    await send(host, { type: "RETURN_TO_LOBBY" })
    expect(state()).toMatchObject({ phase: "lobby", rounds: [], scores: {}, dubs: {}, cast: [] })
    expect(room.session.getTakeFile(annRedo)).toBeUndefined()
    expect(ann.client.uploadStatus("c1")).toBeNull()
    expectInSync(ann, bobAgain)
    // Each player keeps the last game's dubs, takes included, from their own copies.
    for (const p of [host, ann, bobAgain]) {
      expect(p.client.getView().dubs.map((d) => d.key), `${p.name}'s last game`).toEqual([roundOneKey])
      for (const sha256 of [annRedo, bobTake, hostTake]) expect(p.client.getTake(sha256), `${p.name} kept ${sha256}`).toBeDefined()
    }

    // Until the next game starts: then they're gone.
    await send(host, { type: "START_GAME" })
    expect(state().phase).toBe("watching")
    for (const p of [host, ann, bobAgain]) {
      expect(p.client.getView().dubs).toEqual([])
      for (const sha256 of [annRedo, bobTake, hostTake]) expect(p.client.getTake(sha256), `${p.name} dropped ${sha256}`).toBeUndefined()
    }
  })

  it("runs to the final results by itself, and back to the lobby once everyone is ready", async () => {
    const ann = await join("Ann", "ann")
    await room.openScene(packDubbl(pkg))
    await network.flush()
    await send(host, { type: "UPDATE_SETTINGS", settings: { roleAssignment: "random" } })
    await send(host, { type: "START_GAME" })
    for (const phase of ["role-selection", "dubbing", "reveal", "voting", "round-results", "final-results"]) {
      await runPhaseTimer()
      expect(state().phase).toBe(phase)
    }
    expect(state().final).toEqual({ trophies: [], ready: [] })
    await send(ann, { type: "SET_READY", ready: true })
    expectInSync(ann)
    expect(ann.client.getView().dubs.map((d) => d.roundNumber)).toEqual([1])
    await send(host, { type: "SET_READY", ready: true })
    expect(state().phase).toBe("lobby")
    expectInSync(ann)
    // The same round, still listed back in the lobby.
    expect(ann.client.getView().dubs.map((d) => d.roundNumber)).toEqual([1])
  })

  it("plays Solo alone: every role, two rounds with no voting, and every dub kept", async () => {
    await room.openScene(packDubbl(pkg))
    await room.openScene(packDubbl(pkg2))
    await network.flush()
    await send(host, { type: "UPDATE_SETTINGS", settings: { mode: "solo" } })
    expect(state().settings.mode).toBe("solo")
    await send(host, { type: "START_GAME" })

    for (const round of [0, 1]) {
      expect(state()).toMatchObject({ phase: "watching", roundIndex: round })
      await skipWatch()
      expect(state().phase).toBe("dubbing")
      expect(new Set(state().cast.map((c) => c.playerId))).toEqual(new Set(["hosty"]))
      for (const [i, clipId] of ["c1", "c2", "c3", "c4"].entries()) await sendTake(host, clipId, i + 1 + round * 10, 0)
      await send(host, { type: "SET_DONE_DUBBING" })
      // "That's a wrap!" first, then the curtains close for the reveal.
      expect(state().phase).toBe("dubbing")
      expect(state().dubbing?.wrapEndsAt).toBe(clock + LEAD_IN_MS.splash)
      expectInSync()
      await runPhaseTimer()
      expect(state().phase).toBe("reveal")
      await runPhaseTimer()
    }

    expect(state().phase).toBe("final-results")
    expect(state().scores).toEqual({})
    expect(state().final?.trophies).toEqual([])
    expect(state().rounds.map((r) => Object.keys(r.dubs).sort())).toEqual([
      ["c1", "c2", "c3", "c4"],
      ["c1", "c2", "c3", "c4"],
    ])
    expect(host.client.getView().dubs.map((d) => d.roundNumber)).toEqual([1, 2])
    expectInSync()
    await send(host, { type: "SET_READY", ready: true })
    expect(state().phase).toBe("lobby")
  })

  it("ends dubbing at the deadline plus grace, keeping takes that made it, and stays in sync", async () => {
    const ann = await join("Ann", "ann")
    await room.openScene(packDubbl(pkg))
    await network.flush()
    await send(host, { type: "UPDATE_SETTINGS", settings: { roleAssignment: "random" } })
    await send(host, { type: "START_GAME" })
    await skipWatch(ann)
    await runPhaseTimer()
    expect(state().phase).toBe("dubbing")
    const annClip = clipOf("ann")
    await sendTake(ann, annClip, 1, 500)

    const deadline = state().phaseTiming.endsAt! - clock
    expect(hostTimers.filter((t) => !t.cancelled).at(-1)?.ms).toBe(deadline + DUBBING_GRACE_MS)
    await runPhaseTimer()
    expect(state().phase).toBe("reveal")
    expect(Object.keys(state().dubs)).toEqual([annClip])
    // Too late now.
    await sendTake(ann, annClip, 2, 500)
    expect(Object.keys(state().dubs)).toEqual([annClip])
    expectInSync(ann)
  })

  it("gives up on a take the host can't serve, and plays it silent", async () => {
    const ann = await join("Ann", "ann")
    await room.openScene(packDubbl(pkg))
    await network.flush()
    await send(host, { type: "UPDATE_SETTINGS", settings: { roleAssignment: "random" } })
    await send(host, { type: "START_GAME" })
    await skipWatch(ann)
    await runPhaseTimer()
    const annClip = clipOf("ann")

    // The host has Ann's take, but its file can't reach the host player's client.
    const annTake = await sha256Hex(new Uint8Array(200).fill(1))
    const getTakeFile = room.session.getTakeFile.bind(room.session)
    room.session.getTakeFile = (sha256) => (sha256 === annTake ? undefined : getTakeFile(sha256))
    expect(await sendTake(ann, annClip, 1, 500)).toBe(annTake)
    expect(state().dubs[annClip]?.sha256).toBe(annTake)
    expect(host.client.isTakeLost(annTake)).toBe(false)

    // Each retry waits twice as long as the last, and after the last one the take is given up on.
    // (The host player has sent no takes, so their client's only timers are these retries.)
    const waits: number[] = []
    for (let i = 1; i < TAKE_FETCH_ATTEMPTS; i++) {
      const retry = hostClientTimers.filter((t) => !t.cancelled)
      expect(retry, `retry ${i}`).toHaveLength(1)
      waits.push(retry[0].ms)
      retry[0].cancelled = true
      retry[0].fn()
      await network.flush()
    }
    expect(waits).toEqual([1, 2, 4, 8].map((n) => n * TAKE_RETRY_FIRST_MS))
    expect(host.client.isTakeLost(annTake)).toBe(true)

    // The reveal plays as timed anyway, with Ann's line silent for the host player.
    await send(ann, { type: "SET_DONE_DUBBING" })
    await send(host, { type: "SET_DONE_DUBBING" })
    expect(state().phase).toBe("reveal")
    await network.flush()
    expect(host.engine.plays).toHaveLength(1)
    expect(host.engine.missing).toBe(1)
    expect(ann.engine.missing).toBe(0)
    expectInSync(ann)
  })

  it("lets a player leave on purpose, hanging up after a grace period", async () => {
    const ann = await join("Ann", "ann")
    ann.client.leave()
    await network.flush()
    expect(state().players.map((p) => p.id)).toEqual(["hosty"])
    const grace = clientTimers.find((t) => t.ms === LEAVE_GRACE_MS)!
    grace.fn()
    expect(network.isConnected("ann")).toBe(false)
  })

  it("re-fetches a scene when its download fails and the player tries again", async () => {
    const ann = await join("Ann", "ann")
    // The host can't serve the scene's video at first.
    const video = pkg.manifest.media.original.sha256
    hostCache.unavailable.add(video)
    await room.openScene(packDubbl(pkg))
    await network.flush()
    expect(state().players[1].scenes).toEqual({ [pkg.sceneHash]: { state: "failed" } })
    hostCache.unavailable.clear()
    ann.client.retrySceneDownload()
    await network.flush()
    expect(state().players[1].scenes).toEqual({ [pkg.sceneHash]: { state: "ready" } })
    expect(ann.client.getView().scenes.get(pkg.sceneHash)?.sceneHash).toBe(pkg.sceneHash)
  })

  it("opens scenes past MAX_SCENES without adding them to the list", async () => {
    const extra = await Promise.all(Array.from({ length: MAX_SCENES + 1 }, (_, i) => makeScene(`scene-${i}`)))
    for (const p of extra) await room.openScene(packDubbl(p))
    await network.flush()
    expect(state().settings.scenes.map((s) => s.sceneHash)).toEqual(extra.slice(0, MAX_SCENES).map((p) => p.sceneHash))
  })

  it("closing the room hangs up on everyone, telling them it was on purpose", async () => {
    const ann = await join("Ann", "ann")
    expect(ann.client.getView().roomClosed).toBe(false)
    room.close()
    await network.flush()
    expect(network.isConnected("ann")).toBe(false)
    expect(ann.client.getView().roomClosed).toBe(true)
  })
})
