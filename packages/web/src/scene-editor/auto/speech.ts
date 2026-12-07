/**
 * The speech models for the automatic scene maker, run in its worker with
 * transformers.js:
 *
 * - Whisper (base, multilingual, MIT) writes the script with a timestamp
 *   per word.
 * - WeSpeaker ResNet34 (CC BY 4.0) makes a voice print per line, which
 *   script-lines.ts groups into speakers.
 *
 * Model files come from Hugging Face once and stay in the browser's cache.
 */

import {
  AutoModel,
  AutoProcessor,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
  type PreTrainedModel,
  type Processor,
  type ProgressInfo,
} from "@huggingface/transformers"
import type { TimeRange } from "../detect-speech"
import { makeScript } from "./make-script"
import { planWindows, type Word } from "./script-lines"
import type { ScriptResultLine } from "./protocol"

export const SPEECH_SAMPLE_RATE = 16_000

const WHISPER = "onnx-community/whisper-base_timestamped"
const VOICE_PRINT = "onnx-community/wespeaker-voxceleb-resnet34-LM"

/** A voice print needs this much sound to mean much: shorter lines are read with some of their surroundings. */
const MIN_PRINT_SEC = 0.8

interface SpeechModels {
  asr: AutomaticSpeechRecognitionPipeline
  voicePrint: { processor: Processor; model: PreTrainedModel }
}

let models: Promise<SpeechModels> | null = null

/**
 * Downloads (or reads from the cache) and starts both models, once per
 * worker. `cpu` is the device used off the GPU: WebAssembly in a browser
 * ("cpu" when run under Node, for testing).
 */
export function loadSpeechModels(webgpu: boolean, onDownload: (done: number) => void, cpu: "wasm" | "cpu" = "wasm"): Promise<SpeechModels> {
  models ??= (async () => {
    // Every file's bytes, so the bar shows the whole download, not one file at a time.
    const files = new Map<string, { loaded: number; total: number }>()
    const progress_callback = (info: ProgressInfo) => {
      if (info.status !== "progress") return
      files.set(`${info.name}/${info.file}`, { loaded: info.loaded, total: info.total })
      let loaded = 0
      let total = 0
      for (const f of files.values()) {
        loaded += f.loaded
        total += f.total
      }
      if (total) onDownload(Math.min(0.99, loaded / total))
    }
    const asr = (await pipeline("automatic-speech-recognition", WHISPER, {
      device: webgpu ? "webgpu" : cpu,
      dtype: webgpu ? { encoder_model: "fp32", decoder_model_merged: "q4" } : { encoder_model: "q8", decoder_model_merged: "q8" },
      progress_callback,
    })) as AutomaticSpeechRecognitionPipeline
    // The voice-print model is small: it runs on WebAssembly everywhere, which avoids gaps in WebGPU's operators.
    const [printProcessor, printModel] = await Promise.all([
      AutoProcessor.from_pretrained(VOICE_PRINT, { progress_callback }),
      AutoModel.from_pretrained(VOICE_PRINT, { device: cpu, dtype: "fp32", progress_callback }),
    ])
    onDownload(1)
    return {
      asr,
      voicePrint: { processor: printProcessor, model: printModel },
    }
  })()
  models.catch(() => (models = null))
  return models
}

/**
 * The scene's script: its lines, with times, words and a speaker each.
 * `onProgress` gets the stage and the share of it done.
 */
export async function writeScript(
  m: SpeechModels,
  voice: Float32Array,
  speech: readonly TimeRange[],
  speakerCount: number | null,
  onProgress: (stage: "transcribe" | "speakers", done: number) => void,
): Promise<{ lines: ScriptResultLine[]; speakers: number }> {
  const durationSec = voice.length / SPEECH_SAMPLE_RATE
  const { words } = await transcribe(m, voice, speech, (done) => onProgress("transcribe", done))
  onProgress("speakers", 0)
  const script = await makeScript({ words, speech, durationSec }, speakerCount, (ranges) =>
    voicePrints(m, voice, ranges, (done) => onProgress("speakers", done)),
  )
  return { lines: script.lines.map(({ start, end, text, speaker }) => ({ start, end, text, speaker })), speakers: script.speakers }
}

/** Step 1: Whisper's words, window by window (cut at silences), in scene time. */
export async function transcribe(
  m: SpeechModels,
  voice: Float32Array,
  speech: readonly TimeRange[],
  onProgress: (done: number) => void,
): Promise<{ windows: TimeRange[]; words: Word[] }> {
  const windows = planWindows(speech, voice.length / SPEECH_SAMPLE_RATE)
  const words: Word[] = []
  for (const [i, w] of windows.entries()) {
    const audio = voice.slice(Math.floor(w.start * SPEECH_SAMPLE_RATE), Math.ceil(w.end * SPEECH_SAMPLE_RATE))
    const out = await m.asr(audio, { return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5 })
    const result = Array.isArray(out) ? out[0] : out
    for (const chunk of result.chunks ?? []) {
      const [start, end] = chunk.timestamp
      // Times stay inside the window: Whisper can stretch its last word past it.
      words.push({ text: chunk.text, start: w.start + start, end: Math.min(w.end, w.start + (end ?? start + 0.3)) })
    }
    onProgress((i + 1) / windows.length)
  }
  return { windows, words }
}

/** Step 2: a voice print for each stretch (a line), or null where one couldn't be made. */
export async function voicePrints(
  m: SpeechModels,
  voice: Float32Array,
  ranges: readonly TimeRange[],
  onProgress: (done: number) => void,
): Promise<(Float32Array | null)[]> {
  const prints: (Float32Array | null)[] = []
  for (const [i, r] of ranges.entries()) {
    prints.push(await voicePrint(m, voice, r.start, r.end))
    onProgress((i + 1) / ranges.length)
  }
  return prints
}

async function voicePrint(m: SpeechModels, voice: Float32Array, start: number, end: number): Promise<Float32Array | null> {
  try {
    const mid = (start + end) / 2
    const half = Math.max(end - start, MIN_PRINT_SEC) / 2
    const from = Math.max(0, Math.floor((mid - half) * SPEECH_SAMPLE_RATE))
    const to = Math.min(voice.length, Math.ceil((mid + half) * SPEECH_SAMPLE_RATE))
    const { processor, model } = m.voicePrint
    const out = (await model(await processor(voice.slice(from, to)))) as Record<string, { data: Float32Array }>
    const first = Object.values(out)[0]
    return first ? new Float32Array(first.data) : null
  } catch (e) {
    console.warn("Couldn't make a voice print", e)
    return null
  }
}
