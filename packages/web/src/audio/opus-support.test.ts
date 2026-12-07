import { describe, expect, it } from "vitest"
import { pickOpusDecoder, pickOpusEncoder } from "./opus-support"

describe("pickOpusDecoder", () => {
  it("uses the browser's decoder when it might play Ogg Opus", () => {
    expect(pickOpusDecoder("probably")).toBe("native")
    expect(pickOpusDecoder("maybe")).toBe("native")
  })

  it("uses WebAssembly when the browser says it can't (Safari on iPhone)", () => {
    expect(pickOpusDecoder("")).toBe("wasm")
  })
})

describe("pickOpusEncoder", () => {
  it("uses WebCodecs only when it has an encoder that takes the config", () => {
    expect(pickOpusEncoder(true, true)).toBe("webcodecs")
    expect(pickOpusEncoder(true, false)).toBe("wasm")
    expect(pickOpusEncoder(false, false)).toBe("wasm")
  })
})
