import { afterEach, describe, expect, it, vi } from "vitest"
import { prepareMicSession } from "./audio-session"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("prepareMicSession", () => {
  it("switches to play-and-record once, then leaves it alone", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const audioSession = { type: "auto" }
    vi.stubGlobal("navigator", { audioSession })
    expect(prepareMicSession()).toBe(true)
    expect(audioSession.type).toBe("play-and-record")
    expect(prepareMicSession()).toBe(false)
    expect(audioSession.type).toBe("play-and-record")
  })

  it("does nothing where the browser has no audio session", () => {
    vi.stubGlobal("navigator", {})
    expect(prepareMicSession()).toBe(false)
  })
})
