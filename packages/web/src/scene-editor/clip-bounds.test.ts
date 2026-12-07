import { describe, expect, it } from "vitest"
import type { SceneClip } from "@dubbltake/shared"
import { clampClip, clampTime, newClipRange } from "./clip-bounds"

const DURATION = 55_880

function clip(startMs: number, endMs: number): SceneClip {
  return { id: "c_1", roleId: "r_1", startMs, endMs, line: "" }
}

describe("clampTime", () => {
  it("keeps times inside the scene", () => {
    expect(clampTime(1_000, DURATION)).toBe(1_000)
    expect(clampTime(0, DURATION)).toBe(0)
    expect(clampTime(DURATION, DURATION)).toBe(DURATION)
  })

  it("pulls times past the end back to the end", () => {
    expect(clampTime(56_150, DURATION)).toBe(DURATION)
  })

  it("raises negative times to 0", () => {
    expect(clampTime(-250, DURATION)).toBe(0)
  })

  it("rounds to whole milliseconds and treats non-finite numbers as 0", () => {
    expect(clampTime(1_000.6, DURATION)).toBe(1_001)
    expect(clampTime(Number.NaN, DURATION)).toBe(0)
    expect(clampTime(Number.POSITIVE_INFINITY, DURATION)).toBe(0)
  })
})

describe("clampClip", () => {
  it("returns the same object when nothing changes", () => {
    const c = clip(1_000, 2_000)
    expect(clampClip(c, DURATION)).toBe(c)
  })

  it("trims a clip that ends after the scene (the 56.15 s case)", () => {
    expect(clampClip(clip(54_000, 56_150), DURATION)).toMatchObject({ startMs: 54_000, endMs: DURATION })
  })

  it("keeps other fields", () => {
    const c = { ...clip(-5, 60_000), line: "Crikey!", roleId: "r_2" }
    expect(clampClip(c, DURATION)).toEqual({ ...c, startMs: 0, endMs: DURATION })
  })

  it("does not swap edges that are the wrong way round", () => {
    expect(clampClip(clip(3_000, 2_000), DURATION)).toMatchObject({ startMs: 3_000, endMs: 2_000 })
  })

  it("collapses a clip wholly past the end, leaving it for the editor to flag", () => {
    expect(clampClip(clip(57_000, 58_000), DURATION)).toMatchObject({ startMs: DURATION, endMs: DURATION })
  })
})

describe("newClipRange", () => {
  it("starts at the playhead with the given length", () => {
    expect(newClipRange(10_000, 2_000, DURATION)).toEqual({ startMs: 10_000, endMs: 12_000 })
  })

  it("is cut short at the end of the scene", () => {
    expect(newClipRange(55_000, 2_000, DURATION)).toEqual({ startMs: 55_000, endMs: DURATION })
  })

  it("is never empty, even with the playhead at or past the end", () => {
    expect(newClipRange(DURATION, 2_000, DURATION)).toEqual({ startMs: DURATION - 1, endMs: DURATION })
    expect(newClipRange(60_000, 2_000, DURATION)).toEqual({ startMs: DURATION - 1, endMs: DURATION })
  })
})
