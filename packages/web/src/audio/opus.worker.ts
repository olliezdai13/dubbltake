/**
 * Runs the WASM libopus off the main thread, for browsers without their own
 * Opus (opus-fallback.ts is the other end). Decoding a scene's stems takes a
 * moment on a phone, and the page should stay smooth meanwhile.
 */

import wasmUrl from "@evan/opus/wasm/opus.wasm?url"
import { decodeOggOpus, encodeOpus } from "./opus-codec"
import { instantiateOpus, type OpusWasm } from "./opus-wasm"

export type OpusJob = { type: "decode"; file: Uint8Array } | { type: "encode"; samples: Float32Array; bitrate: number }

export type OpusRequest = OpusJob & { id: number }

export type OpusResponse =
  | { id: number; type: "decoded"; channels: Float32Array[]; sampleRate: number }
  | { id: number; type: "encoded"; packets: { data: Uint8Array; samples: number }[]; preSkip: number }
  | { id: number; type: "error"; message: string }

let opus: Promise<OpusWasm> | null = null

function load(): Promise<OpusWasm> {
  opus ??= fetch(wasmUrl)
    .then((res) => {
      if (!res.ok) throw new Error(`Couldn't load the Opus codec (${res.status}).`)
      return res.arrayBuffer()
    })
    .then(instantiateOpus)
  opus.catch(() => (opus = null))
  return opus
}

self.onmessage = async (event: MessageEvent<OpusRequest>) => {
  const request = event.data
  // The transfer list as a plain array, the form every browser has had longest (not the newer options object).
  const reply = (response: OpusResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(response, transfer)
  try {
    const wasm = await load()
    if (request.type === "decode") {
      const { channels, sampleRate } = decodeOggOpus(wasm, request.file)
      // The channels are views into their own buffers, so whole buffers can be handed over.
      reply({ id: request.id, type: "decoded", channels, sampleRate }, [...new Set(channels.map((c) => c.buffer))])
    } else {
      const { packets, preSkip } = encodeOpus(wasm, request.samples, request.bitrate)
      reply({ id: request.id, type: "encoded", packets, preSkip }, packets.map((p) => p.data.buffer))
    }
  } catch (e) {
    reply({ id: request.id, type: "error", message: e instanceof Error ? e.message : String(e) })
  }
}
