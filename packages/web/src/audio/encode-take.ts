/**
 * Turns a recorded take into a small Ogg Opus file for sending to the host, and
 * back into audio.
 *
 * Encoding uses WebCodecs' AudioEncoder where the browser has one that does
 * Opus (Chrome, Firefox 130 on), which gives raw Opus packets. Elsewhere
 * (Safari on iPhone before iOS 26) libopus in WebAssembly gives the same
 * packets (opus-fallback.ts). Either way./ogg-opus.ts wraps them in a standard
 * file, like the scene stems, so every player can decode every take
 * (opus-decode.ts).
 */

import { audioError, audioLog } from "./audio-log"
import { writeOggOpus, type OpusPacket } from "./ogg-opus"
import { decodeOggOpusFile } from "./opus-decode"
import { encodeOpusFallback } from "./opus-fallback"
import { opusEncoderChoice, takeEncoderConfig } from "./opus-support"
import { OPUS_RATE } from "./opus-wasm"
import { withTimeout } from "./timeout"

/** Mono speech at 32 kbps: about 4 KB per second, and clean enough for a dub. */
export const TAKE_BITRATE = 32_000

/** libopus's usual encoder delay at 48 kHz, if the encoder doesn't say. */
const DEFAULT_PRE_SKIP = 312
const DEFAULT_PACKET_SAMPLES = 960
/** Encoding or resampling a take takes well under a second; past this, something is stuck. */
const STEP_TIMEOUT_MS = 15_000

export async function encodeTake(take: AudioBuffer): Promise<Uint8Array> {
  const samples = await resampleMono(take, OPUS_RATE)
  let encoded: { packets: OpusPacket[]; preSkip: number } | null = null
  const choice = await opusEncoderChoice(TAKE_BITRATE)
  audioLog(`encode: ${samples.length} samples with ${choice}`)
  if (choice === "webcodecs") {
    try {
      encoded = await encodeWithWebCodecs(samples)
    } catch (e) {
      audioError("encode: WebCodecs failed, so using the WebAssembly encoder", e)
    }
  }
  encoded ??= await encodeOpusFallback(samples, TAKE_BITRATE)
  return writeOggOpus(encoded.packets, { preSkip: encoded.preSkip, inputSampleRate: take.sampleRate, totalSamples: samples.length })
}

/** Decodes a take file back into audio on `ctx`. */
export function decodeTake(ctx: BaseAudioContext, bytes: Uint8Array): Promise<AudioBuffer> {
  return decodeOggOpusFile(ctx, bytes)
}

async function encodeWithWebCodecs(samples: Float32Array<ArrayBuffer>): Promise<{ packets: OpusPacket[]; preSkip: number }> {
  const packets: OpusPacket[] = []
  let preSkip = DEFAULT_PRE_SKIP
  let failure: unknown = null
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      const samples = chunk.duration ? Math.round((chunk.duration * OPUS_RATE) / 1_000_000) : DEFAULT_PACKET_SAMPLES
      packets.push({ data, samples })
      const description = metadata?.decoderConfig?.description
      if (description) preSkip = preSkipFrom(description) ?? preSkip
    },
    error: (e) => (failure = e),
  })
  try {
    encoder.configure(takeEncoderConfig(TAKE_BITRATE))
    // The encoder holds back its look-ahead, so the end of the take would be
    // lost. A frame of silence pushes it out; the file's last granule
    // position trims the silence off again.
    const padded = new Float32Array(samples.length + DEFAULT_PACKET_SAMPLES)
    padded.set(samples)
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: OPUS_RATE,
      numberOfFrames: padded.length,
      numberOfChannels: 1,
      timestamp: 0,
      data: padded,
    })
    encoder.encode(data)
    data.close()
    await withTimeout(encoder.flush(), STEP_TIMEOUT_MS, "WebCodecs Opus encoding")
  } finally {
    if (encoder.state !== "closed") encoder.close()
  }
  if (failure) throw failure
  return { packets, preSkip }
}

/** The pre-skip from an OpusHead, if the encoder gave one as its decoder description. */
function preSkipFrom(description: AllowSharedBufferSource): number | null {
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description)
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 8)) !== "OpusHead") return null
  return bytes[10] | (bytes[11] << 8)
}

/** The take's first channel at `rate`, resampled by the browser if it was recorded at another rate. */
async function resampleMono(buffer: AudioBuffer, rate: number): Promise<Float32Array<ArrayBuffer>> {
  if (buffer.sampleRate === rate) return new Float32Array(buffer.getChannelData(0))
  const offline = new OfflineAudioContext(1, Math.max(1, Math.round((buffer.length * rate) / buffer.sampleRate)), rate)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  const rendered = await withTimeout(offline.startRendering(), STEP_TIMEOUT_MS, "Resampling the take")
  return new Float32Array(rendered.getChannelData(0))
}
