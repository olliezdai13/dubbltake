import { describe, expect, it } from "vitest"
import type { Action } from "./actions.js"
import { createInitialState, type GameState, type Phase } from "./game-state.js"
import { LEAD_IN_MS, MIN_DUBBING_MS, PACE_MS } from "./pace.js"
import {
  CAST_SPLASH_BEAT_MS,
  DUBBING_GRACE_MS,
  enterPhase,
  nextPhase,
  phaseDone,
  phaseEndSplash,
  PHASE_LEAD_IN_MS,
  phaseTimerAt,
  RANDOM_CAST_SHOW_MS,
  randomCastTimeline,
  REVEAL_END_PAUSE_MS,
  VOTE_CAST_SHOW_MS,
  wrapUpPhase,
} from "./phases.js"
import { reduce } from "./reducer.js"
import { testDub, testPlayer, testScene } from "./testing/fixtures.js"

const NOW = 1_000_000
const sceneA = testScene({ a: ["a1", "a2"], b: ["b1"] }, { hashChar: "a", durationMs: 20_000, lineMs: 4000 })
const sceneB = testScene({ x: ["x1"] }, { hashChar: "b", durationMs: 15_000 })

function lobby(overrides: Partial<GameState["settings"]> = {}): GameState {
  const initial = createInitialState()
  return {
    ...initial,
    players: [testPlayer("p1", { isHost: true }), testPlayer("p2"), testPlayer("p3")],
    settings: { ...initial.settings, mode: "collaborate", dubbingTime: "normal", scenes: [sceneA, sceneB], ...overrides },
  }
}

/** Enters each phase in turn, as the host would, with no randomness to speak of. */
function enter(state: GameState, phase: Phase = nextPhase(state), now = NOW): GameState {
  return enterPhase(state, phase, now, () => 0).reduce(reduce, state)
}

describe("nextPhase", () => {
  it("runs each round in the same order, then the final results after the last", () => {
    const seen: Phase[] = []
    let state = lobby()
    while (seen.length < 16) {
      state = enter(state)
      seen.push(state.phase)
      if (state.phase === "lobby") break
    }
    const round: Phase[] = ["watching", "role-selection", "dubbing", "reveal", "voting", "round-results"]
    expect(seen).toEqual([...round, ...round, "final-results", "lobby"])
  })
})

describe("PHASE_LEAD_IN_MS", () => {
  it("fits the screens' transitions: curtains and a film leader before a scene, a wipe into dubbing, a swap elsewhere", () => {
    expect(PHASE_LEAD_IN_MS).toEqual({
      lobby: 0,
      watching: 1750 + 3000,
      "role-selection": 350,
      dubbing: 1500,
      reveal: 1750 + 3000,
      voting: 350,
      "round-results": 350,
      "final-results": 1750,
    })
  })
})

describe("enterPhase", () => {
  it("starts the first round from the lobby with curtains, then the scene", () => {
    const state = enter(lobby(), "watching")
    expect(state.roundIndex).toBe(0)
    const startsAt = NOW + PHASE_LEAD_IN_MS.watching
    expect(state.phaseTiming).toEqual({ enteredAt: NOW, startsAt, endsAt: startsAt + sceneA.durationMs })
    expect(state.watch).toEqual({ startsAt, endsAt: startsAt + sceneA.durationMs, skipVotes: [] })
  })

  it("times the role vote by the pace", () => {
    const state = enter(enter(lobby({ pace: "fast" }), "watching"), "role-selection")
    expect(state.roleVote).toEqual({ ballots: {}, closed: false })
    expect(state.phaseTiming.endsAt).toBe(NOW + PHASE_LEAD_IN_MS.voting + PACE_MS.roleVote.fast)
    expect(state.cast).toEqual([])
  })

  it("deals roles at random straight away, a moment per role, then a beat and the cast splash", () => {
    const state = enter(enter(lobby({ roleAssignment: "random" }), "watching"), "role-selection")
    expect(state.roleVote).toBeNull()
    expect(state.cast.map((c) => c.roleId)).toEqual(["a", "b"])
    expect(state.spectators).toHaveLength(1)
    const { perRole } = RANDOM_CAST_SHOW_MS
    const startsAt = NOW + PHASE_LEAD_IN_MS["role-selection"]
    expect(state.phaseTiming.endsAt).toBe(startsAt + 2 * perRole + CAST_SPLASH_BEAT_MS + LEAD_IN_MS.splash)
    expect(phaseEndSplash(state)).toEqual({ kind: "cast", at: startsAt + 2 * perRole + CAST_SPLASH_BEAT_MS })
  })

  it("counts the role vote when it closes, shows the cast for a moment, and counts sit-outs once", () => {
    let state = enter(enter(lobby(), "watching"), "role-selection")
    const entered = state.phaseTiming
    state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["a"], done: true } })
    state = reduce(state, { type: "CAST_VOTE", playerId: "p2", ballot: { roleIds: ["b"], done: true } })
    const later = NOW + 5000
    state = wrapUpPhase(state, later, () => 0.5)!.reduce(reduce, state)
    expect(state.phase).toBe("role-selection")
    expect(state.roleVote?.closed).toBe(true)
    expect(state.phaseTiming).toEqual({ ...entered, endsAt: later + VOTE_CAST_SHOW_MS })
    expect(phaseEndSplash(state)).toEqual({ kind: "cast", at: later + VOTE_CAST_SHOW_MS - LEAD_IN_MS.splash })
    expect(state.cast).toEqual([
      { roleId: "a", playerId: "p1" },
      { roleId: "b", playerId: "p2" },
    ])
    expect(state.spectators).toEqual(["p3"])
    expect(state.sitOuts).toEqual({ p3: 1 })
    // Nothing more to wrap up, and dubbing keeps the cast rather than dealing again.
    expect(wrapUpPhase(state, later, () => 0.5)).toBeNull()
    state = enter(state, "dubbing")
    expect(state.cast.map((c) => c.playerId)).toEqual(["p1", "p2"])
    expect(state.sitOuts).toEqual({ p3: 1 })
    expect(state.roleVote).toBeNull()
  })

  it("ignores ballots once the role vote has closed", () => {
    let state = enter(enter(lobby(), "watching"), "role-selection")
    state = wrapUpPhase(state, NOW, () => 0.5)!.reduce(reduce, state)
    const closed = state.roleVote
    state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["a"], done: true } })
    expect(state.roleVote).toBe(closed)
  })

  it("has no wrap-up outside an open role vote", () => {
    const random = enter(enter(lobby({ roleAssignment: "random" }), "watching"), "role-selection")
    expect(wrapUpPhase(random, NOW, () => 0.5)).toBeNull()
    expect(wrapUpPhase(enter(lobby(), "watching"), NOW, () => 0.5)).toBeNull()
  })

  it("gives dubbing time by the most total line length any one player has, after a splash", () => {
    let state = enter(enter(lobby({ dubbingTime: "normal" }), "watching"), "role-selection")
    state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["a"], done: true } })
    state = enter(state, "dubbing")
    // p1 has a's two lines of 4 s: 8 s, times 8.
    expect(state.phaseTiming).toEqual({ enteredAt: NOW, startsAt: NOW + PHASE_LEAD_IN_MS.dubbing, endsAt: NOW + PHASE_LEAD_IN_MS.dubbing + 64_000 })
  })

  it("never gives less than the minimum dubbing time", () => {
    const short = testScene({ a: ["a1"] }, { lineMs: 100 })
    const state = enter(enter(enter(lobby({ scenes: [short], roleAssignment: "random" }), "watching"), "role-selection"), "dubbing")
    expect(state.phaseTiming.endsAt! - state.phaseTiming.startsAt).toBe(MIN_DUBBING_MS)
  })

  it("plays the reveal after curtains, and pauses after it before moving on", () => {
    const state = enter(dubbed(), "reveal")
    const startsAt = NOW + PHASE_LEAD_IN_MS.watching
    expect(state.reveal).toEqual({ playback: { startsAt, endsAt: startsAt + sceneA.durationMs }, reactions: [] })
    expect(state.phaseTiming.endsAt).toBe(startsAt + sceneA.durationMs + REVEAL_END_PAUSE_MS)
    // "Voting time!" shows in the pause, after the dub has ended.
    const splash = phaseEndSplash(state)!
    expect(splash).toEqual({ kind: "voting", at: startsAt + sceneA.durationMs + REVEAL_END_PAUSE_MS - LEAD_IN_MS.splash })
    expect(splash.at).toBeGreaterThan(state.reveal!.playback.endsAt)
  })

  it("scores the round from the votes, and keeps its record", () => {
    let state = enter(enter(dubbed(), "reveal"), "voting")
    expect(state.vote?.candidates.map((c) => c.id)).toEqual(["p1", "p2"])
    state = reduce(state, { type: "CAST_ROUND_VOTE", playerId: "p1", candidateId: "p2" })
    state = reduce(state, { type: "CAST_ROUND_VOTE", playerId: "p3", candidateId: "p2" })
    state = enter(state, "round-results")
    expect(state.rounds).toHaveLength(1)
    expect(state.rounds[0]).toMatchObject({ scene: sceneA, votes: { p1: 0, p2: 2 }, points: { p1: 0, p2: 500 }, spectators: ["p3"] })
    expect(state.rounds[0].dubs).toEqual(state.dubs)
    expect(state.scores).toEqual({ p1: 0, p2: 500 })
  })

  it("adds up points across rounds, and clears each round's own fields", () => {
    let state = enter(enter(enter(dubbed(), "reveal"), "voting"), "round-results")
    state = reduce(state, { type: "UPDATE_SETTINGS", settings: {} })
    state = enter(state, "watching")
    expect(state.roundIndex).toBe(1)
    expect(state.cast).toEqual([])
    expect(state.dubs).toEqual({})
    expect(state.rounds).toHaveLength(1)
    expect(state.sitOuts).toEqual({ p3: 1 })
  })

  it("hands out trophies at the final results", () => {
    let state = enter(enter(enter(dubbed(), "reveal"), "voting"), "round-results")
    state = { ...state, settings: { ...state.settings, scenes: [sceneA] } }
    state = enter(state, "final-results")
    expect(state.phase).toBe("final-results")
    // p1 recorded the most lines. Every line is as long, so longest line is a tie, and p1
    // also has the fewest retakes but keeps just one trophy, which never goes to a runner-up.
    expect(state.final?.trophies).toEqual([{ playerId: "p1", kind: "most-lines" }])
    expect(state.final?.ready).toEqual([])
    expect(state.phaseTiming.endsAt).toBe(NOW + PHASE_LEAD_IN_MS["final-results"] + PACE_MS.finalResults.normal)
  })

  it("goes back to the lobby keeping the scenes and settings, without the game or dropped players", () => {
    let state = enter(dubbed(), "reveal")
    state = reduce(state, { type: "PLAYER_LEFT", playerId: "p3" })
    state = enter(state, "lobby")
    expect(state.phase).toBe("lobby")
    expect(state.phaseTiming.endsAt).toBeNull()
    expect(state.players.map((p) => p.id)).toEqual(["p1", "p2"])
    expect(state.settings.scenes).toEqual([sceneA, sceneB])
    expect(state.rounds).toEqual([])
    expect(state.sitOuts).toEqual({})
  })
})

describe("phaseDone", () => {
  it("ends the watch-along once every connected player wants to skip", () => {
    let state = enter(lobby(), "watching")
    for (const playerId of ["p1", "p2"]) state = reduce(state, { type: "VOTE_SKIP_WATCH", playerId, skip: true })
    expect(phaseDone(state)).toBe(false)
    state = reduce(state, { type: "PLAYER_LEFT", playerId: "p3" })
    expect(phaseDone(state)).toBe(true)
  })

  it("ends the role vote once every connected player locks in, but not a random reveal", () => {
    let state = enter(enter(lobby(), "watching"), "role-selection")
    for (const playerId of ["p1", "p2", "p3"]) {
      expect(phaseDone(state)).toBe(false)
      state = reduce(state, { type: "CAST_VOTE", playerId, ballot: { roleIds: [], done: true } })
    }
    expect(phaseDone(state)).toBe(true)
    // Once closed, the cast it shows runs its full time.
    state = wrapUpPhase(state, NOW, () => 0.5)!.reduce(reduce, state)
    expect(phaseDone(state)).toBe(false)
    expect(phaseDone(enter(enter(lobby({ roleAssignment: "random" }), "watching"), "role-selection"))).toBe(false)
  })

  it("ends dubbing once every connected dubber is done; spectators don't count", () => {
    let state = dubbed()
    expect(phaseDone(state)).toBe(false)
    state = reduce(state, { type: "SET_DONE_DUBBING", playerId: "p1" })
    expect(phaseDone(state)).toBe(false)
    state = reduce(state, { type: "PLAYER_LEFT", playerId: "p2" })
    expect(phaseDone(state)).toBe(true)
  })

  it("ends the vote once every connected voter has voted or skipped", () => {
    let state = enter(enter(dubbed(), "reveal"), "voting")
    const votes: Action[] = [
      { type: "CAST_ROUND_VOTE", playerId: "p1", candidateId: "p2" },
      { type: "CAST_ROUND_VOTE", playerId: "p2", candidateId: null },
      { type: "CAST_ROUND_VOTE", playerId: "p3", candidateId: "p1" },
    ]
    for (const vote of votes) {
      expect(phaseDone(state)).toBe(false)
      state = reduce(state, vote)
    }
    expect(phaseDone(state)).toBe(true)
  })

  it("ends the final results once every connected player is ready", () => {
    let state = enter(enter(enter(enter(dubbed(), "reveal"), "voting"), "round-results"), "final-results")
    for (const playerId of ["p1", "p2"]) state = reduce(state, { type: "SET_READY", playerId, ready: true })
    expect(phaseDone(state)).toBe(false)
    state = reduce(state, { type: "SET_READY", playerId: "p3", ready: true })
    expect(phaseDone(state)).toBe(true)
  })

  it("never ends the reveal or the round results early", () => {
    const reveal = enter(dubbed(), "reveal")
    expect(phaseDone(reveal)).toBe(false)
    expect(phaseDone(enter(enter(reveal, "voting"), "round-results"))).toBe(false)
  })
})

/** Round one dubbed: p1 voices a (two lines, both recorded), p2 voices b (recorded, two takes), p3 spectates. */
function dubbed(): GameState {
  let state = enter(enter(lobby(), "watching"), "role-selection")
  state = reduce(state, { type: "CAST_VOTE", playerId: "p1", ballot: { roleIds: ["a"], done: true } })
  state = reduce(state, { type: "CAST_VOTE", playerId: "p2", ballot: { roleIds: ["b"], done: true } })
  state = enter(state, "dubbing")
  state = reduce(state, { type: "TAKE_RECEIVED", clipId: "a1", dub: testDub("p1", { sha256: "1".repeat(64) }) })
  state = reduce(state, { type: "TAKE_RECEIVED", clipId: "a2", dub: testDub("p1", { sha256: "2".repeat(64) }) })
  state = reduce(state, { type: "TAKE_RECEIVED", clipId: "b1", dub: testDub("p2", { sha256: "3".repeat(64), takeCount: 2 }) })
  return state
}

describe("randomCastTimeline", () => {
  it("deals a moment per role, then a beat, then the splash", () => {
    const t = randomCastTimeline(3)
    expect(t.perRoleMs).toBe(RANDOM_CAST_SHOW_MS.perRole)
    expect(t.dealMs).toBe(3 * RANDOM_CAST_SHOW_MS.perRole)
    expect(t.splashAt).toBe(t.dealMs + CAST_SPLASH_BEAT_MS)
    expect(t.durationMs).toBe(t.splashAt + LEAD_IN_MS.splash)
  })

  it("speeds the deal up for many roles, so it never takes longer than the cap", () => {
    const t = randomCastTimeline(20)
    expect(t.dealMs).toBe(RANDOM_CAST_SHOW_MS.maxDeal)
    expect(t.perRoleMs).toBe(RANDOM_CAST_SHOW_MS.maxDeal / 20)
  })

  it("still shows the splash with no roles", () => {
    expect(randomCastTimeline(0)).toEqual({ perRoleMs: RANDOM_CAST_SHOW_MS.perRole, dealMs: 0, splashAt: CAST_SPLASH_BEAT_MS, durationMs: CAST_SPLASH_BEAT_MS + LEAD_IN_MS.splash })
  })
})

describe("phaseEndSplash", () => {
  it("is not shown while the role vote is open, or in other phases", () => {
    const voting = enter(enter(lobby(), "watching"), "role-selection")
    expect(phaseEndSplash(voting)).toBeNull()
    expect(phaseEndSplash(enter(lobby(), "watching"))).toBeNull()
    expect(phaseEndSplash(lobby())).toBeNull()
  })
})

function soloLobby(overrides: Partial<GameState["settings"]> = {}): GameState {
  const initial = createInitialState()
  return {
    ...initial,
    players: [testPlayer("p1", { isHost: true })],
    settings: { ...initial.settings, mode: "solo", scenes: [sceneA, sceneB], ...overrides },
  }
}

describe("Solo", () => {
  it("skips role selection, voting and round results", () => {
    const seen: Phase[] = []
    let state = soloLobby()
    while (seen.length < 16) {
      state = enter(state)
      seen.push(state.phase)
      if (state.phase === "lobby") break
    }
    const round: Phase[] = ["watching", "dubbing", "reveal"]
    expect(seen).toEqual([...round, ...round, "final-results", "lobby"])
  })

  it("casts the one player in every role as dubbing starts", () => {
    const state = enter(enter(soloLobby(), "watching"))
    expect(state.phase).toBe("dubbing")
    expect(state.cast.map((c) => c.playerId)).toEqual(["p1", "p1"])
    expect(state.cast.map((c) => c.roleId).sort()).toEqual(["a", "b"])
    expect(state.spectators).toEqual([])
  })

  it("keeps each round's record, takes included, with no points or trophies", () => {
    let state = enter(enter(enter(soloLobby(), "watching")), "reveal")
    state = reduce(state, { type: "TAKE_RECEIVED", clipId: "a1", dub: testDub("p1") })
    state = enter(state)
    expect(state.phase).toBe("watching")
    expect(state.roundIndex).toBe(1)
    expect(state.rounds).toHaveLength(1)
    expect(state.rounds[0].dubs.a1?.playerId).toBe("p1")
    expect(state.rounds[0].points).toEqual({})
    state = enter(enter(enter(state)))
    expect(state.phase).toBe("final-results")
    expect(state.rounds.map((r) => r.scene.sceneHash)).toEqual([sceneA.sceneHash, sceneB.sceneHash])
    expect(state.scores).toEqual({})
    expect(state.final?.trophies).toEqual([])
  })

  it("calls the round complete after the reveal, where others call voting time", () => {
    const state = enter(enter(enter(soloLobby(), "watching")), "reveal")
    expect(phaseEndSplash(state)).toEqual({ kind: "round-complete", at: state.phaseTiming.endsAt! - LEAD_IN_MS.splash })
  })
})

describe("Solo's wrap after dubbing", () => {
  const dubbing = () => enter(enter(soloLobby(), "watching"))

  it("shows \"That's a wrap!\" once the player is done, then moves on to the reveal", () => {
    const done = reduce(dubbing(), { type: "SET_DONE_DUBBING", playerId: "p1" })
    expect(phaseDone(done)).toBe(true)
    const later = NOW + 20_000
    const wrapping = wrapUpPhase(done, later, () => 0)!.reduce(reduce, done)
    expect(wrapping.phase).toBe("dubbing")
    // The deadline stays as it was, so the desk's timer doesn't jump.
    expect(wrapping.phaseTiming).toEqual(done.phaseTiming)
    expect(phaseEndSplash(wrapping)).toEqual({ kind: "wrap", at: later })
    expect(phaseTimerAt(wrapping)).toBe(later + LEAD_IN_MS.splash)
    // The splash runs its time, and it's only shown once.
    expect(phaseDone(wrapping)).toBe(false)
    expect(wrapUpPhase(wrapping, later + LEAD_IN_MS.splash, () => 0)).toBeNull()
    expect(nextPhase(wrapping)).toBe("reveal")
  })

  it("wraps when time runs out too, with no grace period, as the one player's takes are already in", () => {
    const state = enter(enter(soloLobby({ dubbingTime: "normal" }), "watching"))
    expect(phaseTimerAt(state)).toBe(state.phaseTiming.endsAt)
    expect(wrapUpPhase(state, state.phaseTiming.endsAt!, () => 0)).toEqual([{ type: "WRAP_DUBBING", endsAt: state.phaseTiming.endsAt! + LEAD_IN_MS.splash }])
  })

  it("is Solo only: a group goes straight to the reveal, after the grace period", () => {
    const group = enter(enter(enter(lobby(), "watching")), "dubbing")
    expect(wrapUpPhase(group, NOW, () => 0)).toBeNull()
    expect(phaseEndSplash(group)).toBeNull()
    expect(phaseTimerAt(group)).toBe(group.phaseTiming.endsAt! + DUBBING_GRACE_MS)
  })
})

describe("Untimed dubbing", () => {
  it("gives Solo dubbing no deadline by default, so it lasts until the player is done", () => {
    const state = enter(enter(soloLobby(), "watching"))
    expect(state.phase).toBe("dubbing")
    expect(state.phaseTiming).toEqual({ enteredAt: NOW, startsAt: NOW + PHASE_LEAD_IN_MS.dubbing, endsAt: null })
    expect(phaseDone(state)).toBe(false)
    expect(phaseDone(reduce(state, { type: "SET_DONE_DUBBING", playerId: "p1" }))).toBe(true)
  })

  it("gives Collaborate dubbing no deadline too, so it lasts until every dubber is done", () => {
    let state = enter(enter(enter(lobby({ dubbingTime: "unlimited", roleAssignment: "random" }), "watching"), "role-selection"), "dubbing")
    expect(state.phaseTiming.endsAt).toBeNull()
    expect(phaseTimerAt(state)).toBeNull()
    const dubbers = [...new Set(state.cast.map((c) => c.playerId))]
    expect(dubbers.length).toBeGreaterThan(1)
    for (const playerId of dubbers) {
      expect(phaseDone(state)).toBe(false)
      state = reduce(state, { type: "SET_DONE_DUBBING", playerId })
    }
    expect(phaseDone(state)).toBe(true)
  })

  it("defaults to untimed in Solo and timed in Collaborate, and can be toggled in both", () => {
    const solo = reduce(createInitialState(), { type: "JOIN_LOBBY", player: testPlayer("p1", { isHost: true }) })
    expect(solo.settings).toMatchObject({ mode: "solo", dubbingTime: "unlimited" })
    expect(reduce(solo, { type: "UPDATE_SETTINGS", settings: { dubbingTime: "normal" } }).settings.dubbingTime).toBe("normal")
    const group = reduce(solo, { type: "JOIN_LOBBY", player: testPlayer("p2") })
    expect(group.settings).toMatchObject({ mode: "collaborate", dubbingTime: "normal" })
    expect(reduce(group, { type: "UPDATE_SETTINGS", settings: { dubbingTime: "unlimited" } }).settings.dubbingTime).toBe("unlimited")
    expect(reduce(group, { type: "LEAVE_ROOM", playerId: "p2" }).settings).toMatchObject({ mode: "solo", dubbingTime: "unlimited" })
  })
})
