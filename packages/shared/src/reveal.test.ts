import { describe, expect, it } from "vitest"
import { playbackPosition, type DubRef } from "./game-state.js"
import { currentReactions, REACTION_SHOW_MS, revealMix, voiceAround } from "./reveal.js"

const clip = (id: string, roleId: string, startMs: number) => ({ id, roleId, startMs, endMs: startMs + 1000, line: "" })
const dub = (playerId: string, sha256: string, sceneStartMs: number): DubRef => ({
  playerId,
  sha256,
  bytes: 10,
  sceneStartMs,
  takeCount: 1,
  complete: true,
})

describe("revealMix", () => {
  const clips = [clip("c3", "jane", 5000), clip("c1", "jane", 1000), clip("c2", "john", 2000), clip("c4", "extra", 3000)]
  const cast = [
    { roleId: "jane", playerId: "p1" },
  ]

  it("plays each take, the original voice everywhere but the cast roles' lines, and silence for missing takes", () => {
    const mix = revealMix(clips, 8000, cast, { c1: dub("p1", "aaa", 500) })
    expect(mix).toEqual({
      // Jane's lines (1 to 2 s, 5 to 6 s) are replaced. Roles that aren't
      // dubbable (no casting at all) and the unmarked stretches keep their voice.
      originalVoice: [
        { startSec: 0, endSec: 1 },
        { startSec: 2, endSec: 5 },
        { startSec: 6, endSec: 8 },
      ],
      takes: [{ clipId: "c1", sha256: "aaa", sceneStartSec: 0.5 }],
      silent: ["c3"],
    })
  })

  it("ignores a take from someone other than the role's player", () => {
    const mix = revealMix(clips, 8000, cast, { c1: dub("p2", "aaa", 500) })
    expect(mix.takes).toEqual([])
    expect(mix.silent).toEqual(["c1", "c3"])
  })

  it("plays the whole voice stem when nobody is cast", () => {
    expect(revealMix(clips, 8000, [], {}).originalVoice).toEqual([{ startSec: 0, endSec: 8 }])
  })
})

describe("voiceAround", () => {
  it("leaves out overlapping and touching ranges, in any order", () => {
    const replaced = [
      { startSec: 4, endSec: 5 },
      { startSec: 1, endSec: 2.5 },
      { startSec: 2, endSec: 3 },
      { startSec: 5, endSec: 6 },
    ]
    expect(voiceAround(10, replaced)).toEqual([
      { startSec: 0, endSec: 1 },
      { startSec: 3, endSec: 4 },
      { startSec: 6, endSec: 10 },
    ])
  })

  it("has nothing left when a range covers the whole scene, and ignores time past the end", () => {
    expect(voiceAround(10, [{ startSec: 0, endSec: 12 }])).toEqual([])
    expect(voiceAround(10, [{ startSec: 8, endSec: 12 }])).toEqual([{ startSec: 0, endSec: 8 }])
  })
})

describe("playbackPosition", () => {
  const playback = { startsAt: 10_000, endsAt: 70_000 }

  it("counts down before the start", () => {
    expect(playbackPosition(playback, 7_500)).toEqual({ stage: "before", sceneSec: 0, secondsToStart: 3 })
  })

  it("gives the scene time while playing, then the end once over", () => {
    expect(playbackPosition(playback, 12_250)).toEqual({ stage: "playing", sceneSec: 2.25, secondsToStart: 0 })
    expect(playbackPosition(playback, 70_000)).toEqual({ stage: "over", sceneSec: 60, secondsToStart: 0 })
  })
})

describe("currentReactions", () => {
  it("gives each player's latest reaction while it's still showing", () => {
    const r = (id: number, playerId: string, sentAt: number) => ({ id, playerId, emoji: "😂" as const, sentAt })
    const reactions = [r(1, "p1", 0), r(2, "p2", 1000), r(3, "p1", 2000)]
    const now = 1000 + REACTION_SHOW_MS
    expect([...currentReactions(reactions, now)]).toEqual([["p1", r(3, "p1", 2000)]])
  })
})
