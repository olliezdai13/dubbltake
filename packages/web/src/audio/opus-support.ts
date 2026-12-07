/**
 * Which Opus path this browser takes, by feature detection: the browser's
 * own codecs where it has them (Chrome, Firefox, Android), libopus in
 * WebAssembly where it doesn't (Safari on iPhone; see opus-fallback.ts).
 */

import { OPUS_RATE } from "./opus-wasm"

export type OpusDecoderChoice = "native" | "wasm"
export type OpusEncoderChoice = "webcodecs" | "wasm"

/** The MIME type of an Ogg Opus file, as the scene stems are labelled. */
const OGG_OPUS = "audio/ogg; codecs=opus"

/**
 * decodeAudioData has no way to ask what it can read, but it reads what the
 * media elements can play. An empty answer from canPlayType is a firm no
 * (Safari on iPhone); "maybe" or "probably" is worth a try.
 */
export function pickOpusDecoder(canPlayOggOpus: string): OpusDecoderChoice {
  return canPlayOggOpus === "" ? "wasm" : "native"
}

/** WebCodecs if it says it can encode the take's Opus, else WebAssembly. */
export function pickOpusEncoder(hasAudioEncoder: boolean, opusConfigSupported: boolean): OpusEncoderChoice {
  return hasAudioEncoder && opusConfigSupported ? "webcodecs" : "wasm"
}

let decoderChoice: OpusDecoderChoice | null = null

export function opusDecoderChoice(): OpusDecoderChoice {
  decoderChoice ??= pickOpusDecoder(typeof document === "undefined" ? "" : document.createElement("audio").canPlayType(OGG_OPUS))
  return decoderChoice
}

/** The WebCodecs config a take is encoded with. */
export function takeEncoderConfig(bitrate: number): AudioEncoderConfig {
  return { codec: "opus", sampleRate: OPUS_RATE, numberOfChannels: 1, bitrate }
}

export async function opusEncoderChoice(bitrate: number): Promise<OpusEncoderChoice> {
  const hasAudioEncoder = typeof AudioEncoder !== "undefined"
  let supported = false
  if (hasAudioEncoder) {
    try {
      supported = (await AudioEncoder.isConfigSupported(takeEncoderConfig(bitrate))).supported === true
    } catch {
      supported = false
    }
  }
  return pickOpusEncoder(hasAudioEncoder, supported)
}
