import { describe, expect, it } from "vitest"
import { PHASE_LEAD_IN_MS, type Phase } from "@dubbltake/shared"
import { filmLeaderTitle, presentationOf, PRESENTATION, screenKeyOf } from "./presentation"
import { transitionMs } from "../ui/transitions/Stage"

const PHASES = Object.keys(PRESENTATION) as Phase[]

describe("presentationOf", () => {
  it("puts the studio phases on the dark theme and the rest on the bright one", () => {
    const dark = PHASES.filter((p) => presentationOf(p).theme === "dark")
    expect(dark.sort()).toEqual(["dubbing", "watching"])
  })

  it("gives the lobby the calm stage", () => {
    expect(presentationOf("lobby").tone).toBe("calm")
    expect(PHASES.filter((p) => presentationOf(p).tone === "calm")).toEqual(["lobby"])
  })

  it("fronts the watch and the reveal with curtains and the film leader", () => {
    for (const phase of ["watching", "reveal"] as const) {
      expect(presentationOf(phase)).toMatchObject({ transition: "curtains", filmLeader: true })
    }
    expect(presentationOf("final-results")).toMatchObject({ transition: "curtains", filmLeader: false })
  })

  it("wipes into dubbing, and only dubbing is quiet", () => {
    expect(presentationOf("dubbing").transition).toBe("wipe")
    expect(PHASES.filter((p) => presentationOf(p).quiet)).toEqual(["dubbing"])
  })

  it("never runs a transition longer than the phase's lead-in", () => {
    for (const phase of PHASES) {
      if (phase === "lobby") continue
      const { transition, filmLeader } = presentationOf(phase)
      const needed = transitionMs(transition) + (filmLeader ? 3000 : 0)
      expect(needed, phase).toBeLessThanOrEqual(PHASE_LEAD_IN_MS[phase])
    }
  })
})

describe("screenKeyOf", () => {
  it("is one key per phase per round, and one for the lobby", () => {
    expect(screenKeyOf({ phase: "lobby", roundIndex: 0 })).toBe("lobby")
    expect(screenKeyOf({ phase: "watching", roundIndex: 0 })).toBe("0:watching")
    expect(screenKeyOf({ phase: "watching", roundIndex: 1 })).toBe("1:watching")
  })
})

describe("filmLeaderTitle", () => {
  it("numbers the round, and names the reveal", () => {
    expect(filmLeaderTitle({ phase: "watching", roundIndex: 1 })).toBe("Round 2")
    expect(filmLeaderTitle({ phase: "reveal", roundIndex: 1 })).toBe("The dub")
  })
})
