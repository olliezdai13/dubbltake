/**
 * Whole-file Opus encoding and decoding on the WASM libopus (opus-wasm.ts),
 * for opus-worker.ts. No browser APIs, so it runs in a worker and in tests.
 */

import { readOggOpus, trimmedSpan, type OpusPacket } from "./ogg-opus"
import { OPUS_RATE, type OpusWasm } from "./opus-wasm"

/** 20 ms frames, like WebCodecs' default. */
export const FRAME_SAMPLES = 960

export interface EncodedOpus {
  packets: OpusPacket[]
  /** Samples at 48 kHz the decoder drops from the start. */
  preSkip: number
}

/**
 * Encodes mono 48 kHz samples to Opus packets. A frame of silence goes in
 * after the end, so the encoder's look-ahead doesn't hold back the last of
 * the audio; the Ogg file's final granule position trims it off again.
 */
export function encodeOpus(opus: OpusWasm, samples: Float32Array, bitrate: number): EncodedOpus {
  const encoder = opus.createEncoder(bitrate)
  try {
    const frames = Math.ceil(samples.length / FRAME_SAMPLES) + 1
    const frame = new Int16Array(FRAME_SAMPLES)
    const packets: OpusPacket[] = []
    for (let f = 0; f < frames; f++) {
      const from = f * FRAME_SAMPLES
      for (let i = 0; i < FRAME_SAMPLES; i++) frame[i] = toInt16(samples[from + i] ?? 0)
      packets.push({ data: encoder.encode(frame), samples: FRAME_SAMPLES })
    }
    return { packets, preSkip: encoder.lookahead }
  } finally {
    encoder.free()
  }
}

export interface DecodedOpus {
  /** One array per channel: views into larger buffers, to save a copy of a long scene. */
  channels: Float32Array[]
  sampleRate: number
}

/** Decodes a whole Ogg Opus file to 48 kHz samples, trimmed as the file says. */
export function decodeOggOpus(opus: OpusWasm, file: Uint8Array): DecodedOpus {
  const stream = readOggOpus(file)
  const count = stream.channels
  const decoder = opus.createDecoder(count)
  try {
    // Sized from the end position when the file gives it, grown if it was wrong.
    let capacity = Math.max(FRAME_SAMPLES, (stream.endGranule ?? 0) + MAX_PACKET_SAMPLES)
    let channels = Array.from({ length: count }, () => new Float32Array(capacity))
    let length = 0
    for (const packet of stream.packets) {
      const pcm = decoder.decode(packet)
      const frames = pcm.length / count
      if (length + frames > capacity) {
        capacity = Math.max(capacity * 2, length + frames)
        channels = channels.map((old) => {
          const grown = new Float32Array(capacity)
          grown.set(old.subarray(0, length))
          return grown
        })
      }
      for (let c = 0; c < count; c++) {
        const out = channels[c]
        for (let i = 0; i < frames; i++) out[length + i] = pcm[i * count + c] / 32768
      }
      length += frames
    }
    const { start, length: kept } = trimmedSpan(length, stream.preSkip, stream.endGranule)
    return { channels: channels.map((channel) => channel.subarray(start, start + kept)), sampleRate: OPUS_RATE }
  } finally {
    decoder.free()
  }
}

/** The longest packet decodes to 120 ms. */
const MAX_PACKET_SAMPLES = 5760

function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample))
  return Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767)
}
