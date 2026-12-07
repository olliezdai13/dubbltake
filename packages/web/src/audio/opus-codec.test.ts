import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { beforeAll, describe, expect, it } from "vitest"
import { decodeOggOpus, encodeOpus, FRAME_SAMPLES } from "./opus-codec"
import { writeOggOpus } from "./ogg-opus"
import { instantiateOpus, OPUS_RATE, type OpusWasm } from "./opus-wasm"

let opus: OpusWasm

beforeAll(async () => {
  const path = createRequire(import.meta.url).resolve("@evan/opus/wasm/opus.wasm")
  opus = await instantiateOpus(readFileSync(path))
})

/** A tone with a sharp click in it, so timing can be checked. */
function testSignal(length: number, clickAt: number): Float32Array {
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) samples[i] = 0.2 * Math.sin((2 * Math.PI * 300 * i) / OPUS_RATE)
  for (let i = 0; i < 48; i++) samples[clickAt + i] = 0.9
  return samples
}

function encodeFile(samples: Float32Array): Uint8Array {
  const { packets, preSkip } = encodeOpus(opus, samples, 32_000)
  return writeOggOpus(packets, { preSkip, inputSampleRate: OPUS_RATE, totalSamples: samples.length })
}

describe("WASM Opus", () => {
  it("encodes 20 ms packets, plus one of padding, with the encoder's look-ahead as pre-skip", () => {
    const { packets, preSkip } = encodeOpus(opus, new Float32Array(FRAME_SAMPLES * 10 + 5), 32_000)
    expect(packets).toHaveLength(12)
    expect(packets.every((p) => p.samples === FRAME_SAMPLES && p.data.length > 0)).toBe(true)
    expect(preSkip).toBeGreaterThan(0)
    expect(preSkip).toBeLessThan(FRAME_SAMPLES)
  })

  it("round-trips a take to exactly its length, in time", () => {
    const length = OPUS_RATE + 123
    const clickAt = 20_000
    const decoded = decodeOggOpus(opus, encodeFile(testSignal(length, clickAt)))
    expect(decoded.sampleRate).toBe(OPUS_RATE)
    expect(decoded.channels).toHaveLength(1)
    const out = decoded.channels[0]
    expect(out.length).toBe(length)
    // No shift in time: the output lines up best with the input at lag 0.
    const input = testSignal(length, clickAt)
    const correlation = (lag: number) => {
      let sum = 0
      for (let i = clickAt - 2000; i < clickAt + 2000; i++) sum += input[i] * out[i + lag]
      return sum
    }
    let best = 0
    for (let lag = -200; lag <= 200; lag++) if (correlation(lag) > correlation(best)) best = lag
    expect(Math.abs(best)).toBeLessThanOrEqual(2)
    // And the tone survives: similar loudness.
    const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length)
    expect(rms(out.subarray(30_000, 40_000))).toBeCloseTo(0.2 / Math.SQRT2, 1)
  })

  it("decodes an empty take to no samples", () => {
    expect(decodeOggOpus(opus, encodeFile(new Float32Array(0))).channels[0].length).toBe(0)
  })
})
