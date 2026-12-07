/**
 * The browser benchmark (the debug view's, BenchPanel.tsx): runs the
 * automatic scene maker's models on the original video of hand-made .dubbl
 * scenes, in the worker exactly as "Just a video" does, then scores each
 * against the .dubbl as the truth (evaluate.ts, score.ts). The result is
 * plain JSON, meant to be read by tools (and AI assistants) rather than
 * people. The Node runner (autobench.run.ts) does the same off the browser.
 */

import { MEDIA_TYPES, unpackDubbl } from "@dubbltake/shared"
import { detectSpeech, mixToMono } from "../../detect-speech"
import { callWorker, readVideo, separateVoices, SPEECH_RATE, speechVoice, type AutoStep } from "../auto-scene"
import { benchResult, evaluateScene, siSdr, type BenchResult, type BenchRules, type BenchScene } from "./evaluate"

export type { BenchResult, BenchRules } from "./evaluate"

export type BenchProgress = (scene: number, total: number, step: string, done: number) => void

/** A scene taking longer than this is recorded as failed, so one stuck scene can't stall the run. */
const SCENE_TIMEOUT_MS = 10 * 60 * 1000

/** Runs the benchmark on .dubbl files, one after another. Errors on one scene are recorded and the rest carry on. */
export async function runBench(files: readonly File[], rules: BenchRules, onProgress: BenchProgress, signal: AbortSignal): Promise<BenchResult> {
  const scenes: BenchScene[] = []
  const errors: BenchResult["errors"] = []
  for (const [i, file] of files.entries()) {
    const label = `scene-${i + 1}`
    // Each scene gets its own abort signal, ended by the run's or by the timeout.
    const scene = new AbortController()
    const stop = () => scene.abort(signal.reason)
    signal.addEventListener("abort", stop)
    const timer = setTimeout(() => scene.abort(new Error(`Timed out after ${SCENE_TIMEOUT_MS / 60_000} minutes`)), SCENE_TIMEOUT_MS)
    try {
      const run = benchScene(file, label, rules, (step, done) => onProgress(i, files.length, step, done), scene.signal)
      const aborted = new Promise<never>((_, reject) => scene.signal.addEventListener("abort", () => reject(scene.signal.reason)))
      scenes.push(await Promise.race([run, aborted]))
    } catch (e) {
      if (signal.aborted) throw e
      console.warn(`Benchmark failed on ${file.name}`, e)
      errors.push({ label, fileName: file.name, message: e instanceof Error ? e.message : String(e) })
    } finally {
      clearTimeout(timer)
      signal.removeEventListener("abort", stop)
    }
  }
  return benchResult(scenes, errors, rules, { userAgent: navigator.userAgent, crossOriginIsolated: globalThis.crossOriginIsolated })
}

async function benchScene(file: File, label: string, rules: BenchRules, onProgress: (step: string, done: number) => void, signal: AbortSignal): Promise<BenchScene> {
  const timings: Record<string, number> = {}
  const time = async <T,>(name: string, task: () => Promise<T>): Promise<T> => {
    const started = performance.now()
    try {
      return await task()
    } finally {
      timings[name] = Math.round(performance.now() - started)
    }
  }
  const progress = (step: AutoStep | string, done: number) => onProgress(step, done)

  const pkg = await time("unpack", async () => unpackDubbl(new Uint8Array(await file.arrayBuffer())))
  const manifest = pkg.manifest
  const original = pkg.files.get(manifest.media.original.sha256)
  if (!original) throw new Error("The .dubbl has no original video.")

  const { durationSec, mix } = await time("video", () => readVideo(new File([original as BlobPart], manifest.media.original.file, { type: MEDIA_TYPES.video }), progress, signal))
  const { voices, backend: separator } = await time("separate", () => separateVoices(mix, progress, signal))
  const voice16 = await speechVoice(voices)
  const speech = detectSpeech(voice16, SPEECH_RATE, rules.speech)
  const transcribed = await time("transcribe", () => callWorker({ type: "transcribe", id: 0, voice: voice16, speech }, progress, signal))
  if (transcribed.type !== "transcribed") throw new Error("Unexpected reply from the worker.")

  const printMaker = async (ranges: readonly { start: number; end: number }[]) => {
    const reply = await callWorker({ type: "prints", id: 0, voice: voice16, ranges: ranges.map(({ start, end }) => ({ start, end })) }, progress, signal)
    if (reply.type !== "prints") throw new Error("Unexpected reply from the worker.")
    return reply.prints
  }
  const voicesVsReferenceSiSdrDb = await referenceSiSdr(pkg.files.get(manifest.media.voice.sha256), voice16)
  return time("evaluate", () =>
    evaluateScene(
      {
        label,
        fileName: file.name,
        manifest,
        durationSec,
        speech,
        windows: transcribed.windows,
        words: transcribed.words,
        backends: { separator, whisper: transcribed.backend },
        timingsMs: timings,
        voicesVsReferenceSiSdrDb,
      },
      rules,
      printMaker,
    ),
  )
}

/** SI-SDR of `ours` (16 kHz mono) against the .dubbl's voices stem, or null if it can't be decoded. */
async function referenceSiSdr(stem: Uint8Array | undefined, ours: Float32Array): Promise<number | null> {
  if (!stem) return null
  try {
    const decoded = await new OfflineAudioContext(1, 1, SPEECH_RATE).decodeAudioData(stem.slice().buffer)
    return siSdr(mixToMono(Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c))), ours)
  } catch {
    return null
  }
}
