/**
 * Opus for browsers that don't have it built in, mainly Safari on iPhone:
 * its decodeAudioData can't read Ogg Opus (the scene stems and every take),
 * and before iOS 26 it has no WebCodecs AudioEncoder to make takes with.
 * The work happens in opus.worker.ts, on libopus compiled to WebAssembly,
 * which is only downloaded the first time it's needed. Takes stay Ogg Opus
 * whichever way they're made, so every player can play every take.
 */

import { audioError, audioLog } from "./audio-log"
import type { OpusPacket } from "./ogg-opus"
import type { OpusJob, OpusRequest, OpusResponse } from "./opus.worker"

type Pending = { resolve: (response: OpusResponse) => void; reject: (error: Error) => void }

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()

/**
 * How long a job may take before the worker is taken to be stuck. Far more
 * than a phone needs: a minute of stereo stem decodes in well under a
 * second on a laptop.
 */
const DECODE_TIMEOUT_MS = 60_000
const ENCODE_TIMEOUT_MS = 30_000

/** Fails every job waiting and drops the worker, so the next job starts a fresh one. */
function resetWorker(reason: string): void {
  for (const waiting of pending.values()) waiting.reject(new Error(reason))
  pending.clear()
  worker?.terminate()
  worker = null
}

function call(job: OpusJob, transfer: Transferable[], timeoutMs: number): Promise<OpusResponse> {
  if (!worker) {
    audioLog("opus: starting the WebAssembly codec worker")
    worker = new Worker(new URL("./opus.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<OpusResponse>) => {
      const waiting = pending.get(event.data.id)
      pending.delete(event.data.id)
      if (!waiting) return
      if (event.data.type === "error") waiting.reject(new Error(event.data.message))
      else waiting.resolve(event.data)
    }
    worker.onerror = (event) => {
      // The worker itself failed (it couldn't load): fail everything waiting, and start afresh next time.
      event.preventDefault()
      audioError("opus: the codec worker failed", event.message, event.filename, event.lineno)
      resetWorker("The Opus codec couldn't start.")
    }
    worker.onmessageerror = (event) => audioError("opus: a reply from the codec worker couldn't be read", event)
  }
  const id = nextId++
  const request: OpusRequest = { ...job, id }
  const started = performance.now()
  return new Promise<OpusResponse>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (!pending.has(id)) return
      audioError(`opus: ${job.type} job ${id} got no answer in ${timeoutMs / 1000} s; restarting the worker`)
      resetWorker(`The Opus codec didn't answer (${job.type}).`)
    }, timeoutMs)
    pending.set(id, {
      resolve: (response) => {
        window.clearTimeout(timer)
        audioLog(`opus: ${job.type} job ${id} done in ${Math.round(performance.now() - started)} ms`)
        resolve(response)
      },
      reject: (error) => {
        window.clearTimeout(timer)
        audioError(`opus: ${job.type} job ${id} failed`, error)
        reject(error)
      },
    })
    worker!.postMessage(request, transfer)
  })
}

/** Decodes an Ogg Opus file into an AudioBuffer for `ctx`, at 48 kHz (Web Audio resamples it as it plays). */
export async function decodeOggOpusFallback(ctx: BaseAudioContext, file: Uint8Array): Promise<AudioBuffer> {
  const copy = file.slice()
  const response = await call({ type: "decode", file: copy }, [copy.buffer], DECODE_TIMEOUT_MS)
  if (response.type !== "decoded") throw new Error("Unexpected reply from the Opus codec.")
  const { channels, sampleRate } = response
  const buffer = ctx.createBuffer(channels.length, Math.max(1, channels[0]?.length ?? 0), sampleRate)
  channels.forEach((channel, c) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c))
  return buffer
}

/** Encodes mono 48 kHz samples into Opus packets, for writeOggOpus. */
export async function encodeOpusFallback(samples: Float32Array, bitrate: number): Promise<{ packets: OpusPacket[]; preSkip: number }> {
  const copy = samples.slice()
  const response = await call({ type: "encode", samples: copy, bitrate }, [copy.buffer], ENCODE_TIMEOUT_MS)
  if (response.type !== "encoded") throw new Error("Unexpected reply from the Opus codec.")
  return { packets: response.packets, preSkip: response.preSkip }
}
