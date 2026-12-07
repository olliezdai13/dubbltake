import { describe, expect, it } from "vitest"
import { revealMix, type SceneClip } from "@dubbltake/shared"
import { revealLayers } from "./reveal-layers"

/** Stand-ins for decoded audio: only the length matters here. */
const audio = (duration: number) => ({ duration }) as AudioBuffer

const clips: SceneClip[] = [
  { id: "c1", roleId: "r1", startMs: 2_000, endMs: 4_000, line: "" },
  { id: "c2", roleId: "r2", startMs: 5_000, endMs: 6_000, line: "" },
  { id: "c3", roleId: "r1", startMs: 7_000, endMs: 8_000, line: "" },
]
const stems = { voice: audio(10), noVoice: audio(10) }
const take = audio(2.5)

describe("revealLayers", () => {
  it("plays the no-voice stem throughout, the voice around cast lines, and each take from its start", () => {
    const mix = revealMix(
      clips,
      10_000,
      [{ roleId: "r1", playerId: "p1" }],
      { c1: dub("p1", "a", 1_900), c3: dub("p1", "b", 6_900) },
    )
    const layers = revealLayers(mix, stems, () => take)
    expect(layers).toEqual([
      { buffer: stems.noVoice, sceneOffset: 0 },
      { buffer: stems.voice, sceneOffset: 0, from: 0, to: 2 },
      { buffer: stems.voice, sceneOffset: 0, from: 4, to: 7 },
      { buffer: stems.voice, sceneOffset: 0, from: 8, to: 10 },
      { buffer: take, sceneOffset: 1.9 },
      { buffer: take, sceneOffset: 6.9 },
    ])
  })

  it("leaves out takes it has no audio for, so their lines are silent", () => {
    const mix = revealMix(clips, 10_000, [{ roleId: "r1", playerId: "p1" }], { c1: dub("p1", "a", 2_000), c3: dub("p1", "b", 7_000) })
    const layers = revealLayers(mix, stems, (sha256) => (sha256 === "a" ? take : undefined))
    expect(layers.filter((l) => l.buffer === take)).toEqual([{ buffer: take, sceneOffset: 2 }])
  })
})

function dub(playerId: string, sha256: string, sceneStartMs: number) {
  return { playerId, sha256, bytes: 100, sceneStartMs, takeCount: 1, complete: true }
}
