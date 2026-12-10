import { describe, expect, it } from "vitest"
import { advance, clapCue, redo, cleanDeviceLabel, describeSync, describeVolume, progressState, summaryRows, WIZARD_START, type WizardState } from "./wizard-model"

const at = (change: Partial<WizardState>): WizardState => ({
  ...WIZARD_START,
  ...change,
})

describe("mic setup wizard", () => {
  it("goes mic, volume, sync, done on speakers", () => {
    let state = at({ output: "speakers", step: "mic", phase: "result" })
    state = advance(state)
    expect(state.step).toBe("volume")
    expect(state.phase).toBe("ready")
    state = advance({
      ...state,
      phase: "result",
      volume: { level: 1.4, tooQuiet: false, clipping: false },
    })
    expect(state.step).toBe("sync")
    state = advance({
      ...state,
      phase: "result",
      sync: { kind: "measured", ms: 80 },
    })
    expect(state.step).toBe("done")
  })

  it("syncs on headphones too, by clapping", () => {
    const state = advance(at({ output: "headphones", step: "volume", phase: "result", volume: { level: 1, tooQuiet: false, clipping: false } }))
    expect(state.step).toBe("sync")
    expect(progressState(state, "sync")).toBe("now")
  })

  it("says when sync was skipped", () => {
    const state = advance(at({ output: "speakers", step: "sync", phase: "failed", sync: { kind: "skipped" } }))
    expect(state.step).toBe("done")
    expect(progressState(state, "sync")).toBe("skipped")
    expect(summaryRows(state).find((r) => r.label === "Sync")).toEqual({ label: "Sync", value: "Skipped", mark: "skipped" })
  })

  it("says when the typical timing stands in for a failed sync", () => {
    const state = advance(at({ output: "headphones", step: "sync", phase: "failed", sync: { kind: "typical", ms: 40 } }))
    expect(state.step).toBe("done")
    expect(summaryRows(state).find((r) => r.label === "Sync")?.value).toBe("Typical (40 ms earlier)")
    expect(describeSync({ kind: "typical", ms: 40 }).detail).toContain("40 ms earlier")
  })

  it("cues the claps: get ready, listen to the count-in, then clap", () => {
    expect(clapCue(0, 4).text).toBe("Get ready\u2026")
    expect(clapCue(3, 4)).toEqual({ text: "Listen\u2026 3", clapping: false })
    expect(clapCue(5, 4)).toEqual({ text: "Clap!", clapping: true })
  })

  it("shows each step's progress", () => {
    const state = at({ output: "speakers", step: "volume", phase: "busy" })
    expect(progressState(state, "mic")).toBe("done")
    expect(progressState(state, "volume")).toBe("now")
    expect(progressState(state, "sync")).toBe("todo")
    expect(progressState({ ...state, phase: "result" }, "volume")).toBe("done")
  })

  it("explains the volume in plain words", () => {
    expect(describeVolume({ level: 1.02, tooQuiet: false, clipping: false })).toEqual({ headline: "Your volume is spot on.", detail: "" })
    expect(describeVolume({ level: 1.8, tooQuiet: false, clipping: false }).headline).toBe("We turned you up to 180%.")
    expect(describeVolume({ level: 0.7, tooQuiet: false, clipping: false }).headline).toBe("We turned you down to 70%.")
  })

  it("says what it set even when the mic is too quiet, and to redo after turning it up", () => {
    const quiet = describeVolume({ level: 4, tooQuiet: true, clipping: false })
    expect(quiet.headline).toBe("We turned you up to 400%, the most we can.")
    expect(quiet.detail).toContain("Redo this step after")
    expect(describeVolume({ level: 0.5, tooQuiet: false, clipping: true })).toEqual({
      headline: "We turned you down to 50%.",
      detail: "But your mic is distorting. Turn it down in your sound settings, then Redo.",
    })
    const state = at({ step: "done", volume: { level: 4, tooQuiet: true, clipping: false } })
    expect(summaryRows(state).find((r) => r.label === "Volume")).toEqual({ label: "Volume", value: "400% (the most)", mark: "warn" })
  })

  it("redoes a step from its start screen, not straight into measuring", () => {
    const state = redo(at({ output: "speakers", step: "volume", phase: "result", volume: { level: 1.4, tooQuiet: false, clipping: false } }))
    expect(state.step).toBe("volume")
    expect(state.phase).toBe("ready")
    expect(redo(at({ step: "sync", phase: "failed", error: "x" })).error).toBeNull()
  })

  it("explains the sync in plain words", () => {
    expect(describeSync({ kind: "measured", ms: 6 }).headline).toBe("You're right on time.")
    expect(describeSync({ kind: "measured", ms: 82.4 }).headline).toBe("We'll move your lines 82 ms earlier.")
    expect(describeSync({ kind: "measured", ms: -40 }).headline).toBe("You're right on time.")
  })

  it("tidies the mic's name", () => {
    expect(cleanDeviceLabel("Default - MacBook Pro Microphone (Built-in)")).toBe("MacBook Pro Microphone (Built-in)")
    expect(cleanDeviceLabel("USB Audio Device (046d:0825)")).toBe("USB Audio Device")
    expect(cleanDeviceLabel("")).toBe("Your mic")
  })
})
