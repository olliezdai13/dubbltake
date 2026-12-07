/**
 * Decodes an Ogg Opus file (a scene stem or a take) into audio on `ctx`:
 * with decodeAudioData where the browser reads Ogg Opus, and libopus in
 * WebAssembly where it doesn't (Safari on iPhone) or where it tried and
 * failed or never answered.
 */

import { audioError, audioLog } from "./audio-log"
import { decodeOggOpusFallback } from "./opus-fallback"
import { opusDecoderChoice } from "./opus-support"
import { withTimeout } from "./timeout"

/** decodeAudioData has been seen to never settle on files Safari can't read. */
const NATIVE_DECODE_TIMEOUT_MS = 20_000

export async function decodeOggOpusFile(ctx: BaseAudioContext, bytes: Uint8Array): Promise<AudioBuffer> {
  const choice = opusDecoderChoice()
  if (choice === "native") {
    try {
      // decodeAudioData takes ownership of the buffer, so give it a copy.
      const buffer = await withTimeout(ctx.decodeAudioData(bytes.slice().buffer), NATIVE_DECODE_TIMEOUT_MS, "decodeAudioData")
      audioLog(`decode: ${bytes.length} bytes natively, ${buffer.duration.toFixed(2)} s`)
      return buffer
    } catch (e) {
      audioError("decode: the browser couldn't decode Ogg Opus, so using the WebAssembly decoder", e)
    }
  }
  const buffer = await decodeOggOpusFallback(ctx, bytes)
  audioLog(`decode: ${bytes.length} bytes in WebAssembly${choice === "wasm" ? " (no native Ogg Opus)" : ""}, ${buffer.duration.toFixed(2)} s`)
  return buffer
}
