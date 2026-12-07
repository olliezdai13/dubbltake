/**
 * Splits a scene's sound into the voices and everything else, in the
 * worker, with HTDemucs (Meta's MIT-licensed model, as ONNX) on ONNX
 * Runtime Web: WebGPU where the browser has it, else WebAssembly.
 *
 * The model works on 7.8 s segments of 44.1 kHz stereo; segments overlap
 * by a quarter and are cross-faded. Only the vocals stem is kept: the
 * caller makes "everything else" by taking the voices out of the mix, so
 * nothing but the voices is lost or changed.
 */

import { CONSTANTS, prepareModelInput, standaloneIspec, type TrackSpec } from "demucs-web"
import type * as Ort from "onnxruntime-web"
import type { Backend } from "./protocol"
import { fetchModel } from "./model-cache"

/** Mirrored by the demucs-web author on Hugging Face (htdemucs, exported with its STFT outside the graph). */
export const SEPARATOR_MODEL_URL = CONSTANTS.DEFAULT_MODEL_URL
export const SEPARATOR_SAMPLE_RATE = CONSTANTS.SAMPLE_RATE

const VOCALS = CONSTANTS.TRACKS.indexOf("vocals")
const SEGMENT = CONSTANTS.TRAINING_SAMPLES
const BINS = CONSTANTS.MODEL_SPEC_BINS
const FRAMES = CONSTANTS.MODEL_SPEC_FRAMES

export interface Separator {
  session: Ort.InferenceSession
  backend: Backend
}

let session: Promise<Separator> | null = null

/** Downloads (or reads from the cache) and starts the model, once per worker. */
export function loadSeparator(ort: typeof Ort, webgpu: boolean, onDownload: (done: number) => void): Promise<Separator> {
  session ??= (async (): Promise<Separator> => {
    const model = await fetchModel(SEPARATOR_MODEL_URL, onDownload)
    if (webgpu) {
      try {
        return { session: await ort.InferenceSession.create(model, { executionProviders: ["webgpu"], graphOptimizationLevel: "basic" }), backend: "webgpu" }
      } catch (e) {
        console.warn("WebGPU couldn't run the voice separator, using WebAssembly", e)
      }
    }
    return { session: await ort.InferenceSession.create(model, { executionProviders: ["wasm"], graphOptimizationLevel: "basic" }), backend: "wasm" }
  })()
  session.catch(() => (session = null))
  return session
}

/** The voices in a stereo 44.1 kHz mix, same length. `onProgress` gets the share done, 0 to 1. */
export async function separateVocals(
  ort: typeof Ort,
  model: Ort.InferenceSession,
  left: Float32Array,
  right: Float32Array,
  onProgress: (done: number) => void,
): Promise<{ left: Float32Array; right: Float32Array }> {
  const total = left.length
  const stride = Math.floor(SEGMENT * (1 - CONSTANTS.SEGMENT_OVERLAP))
  const fade = Math.floor(stride / 2)
  const outLeft = new Float32Array(total)
  const outRight = new Float32Array(total)
  const weights = new Float32Array(total)
  const starts: number[] = []
  for (let start = 0; start < total; start += stride) {
    starts.push(start)
    if (start + SEGMENT >= total) break
  }

  for (const [n, start] of starts.entries()) {
    const length = Math.min(SEGMENT, total - start)
    const segLeft = new Float32Array(SEGMENT)
    const segRight = new Float32Array(SEGMENT)
    segLeft.set(left.subarray(start, start + length))
    segRight.set(right.subarray(start, start + length))

    const input = prepareModelInput(segLeft, segRight)
    const feeds: Record<string, Ort.Tensor> = {
      [model.inputNames[0]]: new ort.Tensor("float32", input.waveform, [1, 2, SEGMENT]),
    }
    if (model.inputNames.length > 1) feeds[model.inputNames[1]] = new ort.Tensor("float32", input.magSpec, [1, 4, BINS, FRAMES])
    const results = await model.run(feeds)

    // Two outputs: the time branch [1, tracks, 2, samples] and the spectrogram branch [1, tracks, 4, bins, frames].
    let time: Float32Array | null = null
    let timeSamples = 0
    let spec: Float32Array | null = null
    for (const name of model.outputNames) {
      const t = results[name]
      if (t.dims.length === 4 && t.dims[2] === 2) {
        time = t.data as Float32Array
        timeSamples = t.dims[3]
      } else if (t.dims.length === 5 && t.dims[2] === 4) spec = t.data as Float32Array
    }
    if (!time) throw new Error("The voice separator gave an unexpected result.")
    const fromSpec = spec ? standaloneIspec(vocalsSpec(spec), SEGMENT) : null
    const timeLeft = VOCALS * 2 * timeSamples
    const timeRight = timeLeft + timeSamples

    const first = n === 0
    const last = n === starts.length - 1
    for (let i = 0; i < length; i++) {
      const fadeIn = first ? 1 : Math.min(1, (i + 1) / fade)
      const fadeOut = last ? 1 : Math.min(1, (length - i) / fade)
      const weight = Math.min(fadeIn, fadeOut)
      const l = time[timeLeft + i] + (fromSpec ? fromSpec.left[i] : 0)
      const r = time[timeRight + i] + (fromSpec ? fromSpec.right[i] : 0)
      outLeft[start + i] += l * weight
      outRight[start + i] += r * weight
      weights[start + i] += weight
    }
    for (const t of Object.values(results)) t.dispose()
    onProgress((n + 1) / starts.length)
  }

  for (let i = 0; i < total; i++) {
    if (weights[i] > 0) {
      outLeft[i] /= weights[i]
      outRight[i] /= weights[i]
    }
  }
  return { left: outLeft, right: outRight }
}

/** The vocals track out of the spectrogram branch, laid out the way standaloneIspec reads it. */
function vocalsSpec(spec: Float32Array): TrackSpec {
  const plane = BINS * FRAMES
  const base = VOCALS * 4 * plane
  return {
    leftReal: spec.slice(base, base + plane),
    leftImag: spec.slice(base + plane, base + 2 * plane),
    rightReal: spec.slice(base + 2 * plane, base + 3 * plane),
    rightImag: spec.slice(base + 3 * plane, base + 4 * plane),
  }
}
