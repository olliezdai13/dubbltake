/**
 * The automatic scene maker's worker: the voice separator and the speech
 * models run here, off the page's thread, so the editor stays responsive.
 * Requests and replies are in protocol.ts.
 */

import { env } from "@huggingface/transformers"
import * as ort from "onnxruntime-web/webgpu"
import type { AutoStage, WorkerRequest, WorkerResponse } from "./protocol"
import { loadSeparator, separateVocals } from "./separate-voices"
import { loadSpeechModels, transcribe, voicePrints, writeScript } from "./speech"

env.allowLocalModels = false

// ONNX Runtime's WebAssembly isn't bundled (it's over the host's file size limit), so it comes from
// jsDelivr, matching this exact version. Set here rather than left to transformers.js, which may hold its
// own copy of the runtime (the dev server pre-bundles one into it) and only sets the path on that.
const ORT_FILES = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`
ort.env.wasm.wasmPaths = {
  mjs: `${ORT_FILES}ort-wasm-simd-threaded.asyncify.mjs`,
  wasm: `${ORT_FILES}ort-wasm-simd-threaded.asyncify.wasm`,
}

const scope = self as unknown as { postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void; onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null }

let gpu: Promise<boolean> | null = null
/** Whether this browser can run models on the GPU from a worker. */
function hasWebGpu(): Promise<boolean> {
  gpu ??= (async () => {
    try {
      const nav = navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }
      return !!(await nav.gpu?.requestAdapter())
    } catch {
      return false
    }
  })()
  return gpu
}

scope.onmessage = (e) => void handle(e.data)

async function handle(request: WorkerRequest): Promise<void> {
  const { id } = request
  const progress = (stage: AutoStage, done: number) => scope.postMessage({ type: "progress", id, stage, done })
  try {
    const webgpu = await hasWebGpu()
    if (request.type === "separate") {
      const { session, backend } = await loadSeparator(ort, webgpu, (done) => progress("separator-download", done))
      progress("separate", 0)
      const voices = await separateVocals(ort, session, request.left, request.right, (done) => progress("separate", done))
      scope.postMessage({ type: "separated", id, left: voices.left, right: voices.right, backend }, [voices.left.buffer, voices.right.buffer])
      return
    }
    const models = await loadSpeechModels(webgpu, (done) => progress("speech-download", done))
    if (request.type === "script") {
      progress("transcribe", 0)
      const { lines, speakers } = await writeScript(models, request.voice, request.speech, request.speakers, progress)
      scope.postMessage({ type: "script", id, lines, speakers })
    } else if (request.type === "transcribe") {
      progress("transcribe", 0)
      const { windows, words } = await transcribe(models, request.voice, request.speech, (done) => progress("transcribe", done))
      scope.postMessage({ type: "transcribed", id, windows, words, backend: webgpu ? "webgpu" : "wasm" })
    } else {
      progress("speakers", 0)
      const prints = await voicePrints(models, request.voice, request.ranges, (done) => progress("speakers", done))
      scope.postMessage({ type: "prints", id, prints })
    }
  } catch (e) {
    console.warn("Automatic scene step failed", e)
    scope.postMessage({ type: "error", id, message: e instanceof Error ? e.message : String(e) })
  }
}
