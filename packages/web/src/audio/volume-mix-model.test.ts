import { describe, expect, it } from "vitest"
import { channelGain, DEFAULT_MIX, parseMix, type VolumeMix } from "./volume-mix-model"

const mix = (over: Partial<VolumeMix>): VolumeMix => ({ ...DEFAULT_MIX, ...over })

describe("channelGain", () => {
  it("scales SFX and Scene by Master", () => {
    const m = mix({ master: { volume: 0.5, muted: false }, sfx: { volume: 0.8, muted: false } })
    expect(channelGain(m, "sfx")).toBeCloseTo(0.4)
    expect(channelGain(m, "scene")).toBeCloseTo(0.5)
    expect(channelGain(m, "master")).toBeCloseTo(0.5)
  })

  it("is silent when the channel or Master is muted", () => {
    expect(channelGain(mix({ scene: { volume: 1, muted: true } }), "scene")).toBe(0)
    expect(channelGain(mix({ master: { volume: 1, muted: true } }), "sfx")).toBe(0)
    expect(channelGain(mix({ scene: { volume: 1, muted: true } }), "sfx")).toBe(DEFAULT_MIX.sfx.volume)
  })
})

describe("parseMix", () => {
  it("gives the defaults for nothing saved or junk", () => {
    expect(parseMix(null)).toEqual(DEFAULT_MIX)
    expect(parseMix("{not json")).toEqual(DEFAULT_MIX)
  })

  it("keeps valid values and drops the rest", () => {
    const saved = JSON.stringify({ master: { volume: 0.3, muted: true }, scene: { volume: 7, muted: "yes" } })
    const m = parseMix(saved)
    expect(m.master).toEqual({ volume: 0.3, muted: true })
    expect(m.scene).toEqual(DEFAULT_MIX.scene)
  })

  it("takes SFX from the old sound effects setting until the mix has its own", () => {
    const legacy = JSON.stringify({ volume: 0.25, muted: true })
    expect(parseMix(null, legacy).sfx).toEqual({ volume: 0.25, muted: true })
    const saved = JSON.stringify({ sfx: { volume: 0.9, muted: false } })
    expect(parseMix(saved, legacy).sfx).toEqual({ volume: 0.9, muted: false })
  })
})
