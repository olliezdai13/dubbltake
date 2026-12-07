/**
 * The benchmark in Node, for fast experiments: `npm run autobench -w
 * packages/web` with AUTOBENCH_DIR set to a folder of hand-made .dubbl
 * scenes. Same code as the browser (separate-voices.ts, speech.ts,
 * make-script.ts, evaluate.ts), on onnxruntime-node (CPU), so numbers are
 * close to but not the same as the browser's WebGPU run. Needs ffmpeg on the
 * PATH (Node can't decode audio by itself).
 *
 * Every model step is cached on disk per scene (voices, Whisper's words,
 * and voice prints per time range), so after the first run
 * an experiment that only changes the script step scores in seconds.
 *
 * Environment:
 * - AUTOBENCH_DIR: folder of .dubbl files (required).
 * - AUTOBENCH_CACHE: cache folder (default node_modules/.cache/autobench).
 * - AUTOBENCH_OUT: where to write the result JSON (default in the cache folder).
 * - AUTOBENCH_RULES: JSON merged over the default rules, e.g. {"lines":{"maxPauseSec":0.5}}.
 * - AUTOBENCH_LABEL: a name for this run, stored in the result.
 * - AUTOBENCH_SWEEP: a JSON array of {"label", "rules"} to score several rule
 *   sets in one go (models load once). Each result goes to AUTOBENCH_OUT_DIR
 *   (default the cache's results folder) as <label>.json.
 *
 * Status: outdated. This was built for an earlier round of tuning and has
 * not kept up with the scene maker, so expect rough edges and numbers that
 * are only a loose guide. It should be reworked alongside the next round of
 * work on turning a video into a .dubbl automatically.
 */

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import * as ort from "onnxruntime-node"
import { it } from "vitest"
import { unpackDubbl } from "@dubbltake/shared"
import { DEFAULT_SPEECH_DETECTION, detectSpeech } from "../../detect-speech"
import { SCRIPT_RULES, type PrintMaker } from "../make-script"
import { SEPARATOR_MODEL_URL, separateVocals } from "../separate-voices"
import { loadSpeechModels, transcribe, voicePrints } from "../speech"
import { benchResult, evaluateScene, siSdr, type BenchRules, type BenchScene } from "./evaluate"

const DIR = process.env.AUTOBENCH_DIR
const CACHE = resolve(process.env.AUTOBENCH_CACHE ?? "node_modules/.cache/autobench")
const RATE = 16_000

type Overrides = Partial<{ [K in keyof BenchRules]: Partial<BenchRules[K]> }>

it("autobench", async () => {
  if (!DIR) throw new Error("Set AUTOBENCH_DIR to a folder of .dubbl files.")
  mkdirSync(CACHE, { recursive: true })
  const models = await loadSpeechModels(false, () => {}, "cpu")
  const sweep = process.env.AUTOBENCH_SWEEP ? (JSON.parse(process.env.AUTOBENCH_SWEEP) as { label: string; rules: Overrides }[]) : null
  if (!sweep) {
    await runConfig(models, mergeRules(JSON.parse(process.env.AUTOBENCH_RULES ?? "{}")), process.env.AUTOBENCH_LABEL ?? null, process.env.AUTOBENCH_OUT, true)
    return
  }
  const outDir = process.env.AUTOBENCH_OUT_DIR ?? join(CACHE, "results")
  const lines: string[] = []
  for (const { label, rules } of sweep) {
    const summary = await runConfig(models, mergeRules(rules), label, join(outDir, `${label}.json`), false)
    lines.push(summary)
  }
  console.log(lines.join("\n"))
}, 3_600_000)

/** Scores every scene with one rule set; writes the result and returns the MEAN line. */
async function runConfig(models: Awaited<ReturnType<typeof loadSpeechModels>>, rules: BenchRules, runLabel: string | null, outFile: string | undefined, verbose: boolean): Promise<string> {
  const files = readdirSync(DIR!)
    .filter((f) => f.endsWith(".dubbl"))
    .sort()
  const scenes: BenchScene[] = []
  const errors: { label: string; fileName: string; message: string }[] = []

  for (const [i, fileName] of files.entries()) {
    const label = `scene-${i + 1}`
    try {
      const timings: Record<string, number> = {}
      const pkg = await unpackDubbl(new Uint8Array(readFileSync(join(DIR!, fileName))))
      const { manifest } = pkg
      const sceneDir = join(CACHE, manifest.media.original.sha256.slice(0, 16))
      mkdirSync(sceneDir, { recursive: true })
      const durationSec = manifest.media.original.durationMs / 1000

      const voice16 = await cachedF32(join(sceneDir, "voice16.f32"), async () => {
        const started = Date.now()
        const mix = decode(pkg.files.get(manifest.media.original.sha256)!, 2, 44_100, sceneDir, "original.mp4")
        const n = Math.round(durationSec * 44_100)
        const left = new Float32Array(n)
        const right = new Float32Array(n)
        for (let k = 0; k < Math.min(n, mix.length / 2); k++) {
          left[k] = mix[2 * k]
          right[k] = mix[2 * k + 1]
        }
        const voices = await separateVocals(ort as never, (await separator()) as never, left, right, () => {})
        const inter = new Float32Array(2 * n)
        for (let k = 0; k < n; k++) {
          inter[2 * k] = voices.left[k]
          inter[2 * k + 1] = voices.right[k]
        }
        timings.separate = Date.now() - started
        return resample(inter, sceneDir)
      })

      const speech = detectSpeech(voice16, RATE, rules.speech)
      const speechKey = hash(JSON.stringify(speech))
      const transcript = await cachedJson(join(sceneDir, `transcript-${speechKey}.json`), () => transcribe(models, voice16, speech, () => {}))
      const reference = await cachedJson(join(sceneDir, "reference-sisdr.json"), async () => {
        const stem = pkg.files.get(manifest.media.voice.sha256)
        return stem ? siSdr(decode(stem, 1, RATE, sceneDir, "voice.opus"), voice16) : null
      })

      const printsFile = join(sceneDir, "prints.json")
      const store: Record<string, number[] | null> = existsSync(printsFile) ? JSON.parse(readFileSync(printsFile, "utf8")) : {}
      const printMaker: PrintMaker = async (ranges) => {
        const key = (r: { start: number; end: number }) => `${r.start.toFixed(3)}-${r.end.toFixed(3)}`
        const missing = ranges.filter((r) => !(key(r) in store))
        if (missing.length) {
          const made = await voicePrints(models, voice16, missing, () => {})
          missing.forEach((r, k) => (store[key(r)] = made[k] ? Array.from(made[k]!) : null))
          writeFileSync(printsFile, JSON.stringify(store))
        }
        return ranges.map((r) => (store[key(r)] ? new Float32Array(store[key(r)]!) : null))
      }

      scenes.push(
        await evaluateScene(
          {
            label,
            fileName,
            manifest,
            durationSec,
            speech,
            windows: transcript.windows,
            words: transcript.words,
            backends: { separator: "cpu", whisper: "cpu" },
            timingsMs: timings,
            voicesVsReferenceSiSdrDb: reference,
          },
          rules,
          printMaker,
        ),
      )
    } catch (e) {
      console.error(`${label} failed`, e)
      errors.push({ label, fileName, message: e instanceof Error ? e.message : String(e) })
    }
  }

  const result = { ...benchResult(scenes, errors, rules, { userAgent: `node ${process.version}`, crossOriginIsolated: false }), label: runLabel }
  const out = outFile ?? join(CACHE, "results", `${result.generatedAt.replace(/[:.]/g, "-")}.json`)
  mkdirSync(join(out, ".."), { recursive: true })
  writeFileSync(out, JSON.stringify(result, null, 1))
  const text = report(result.summary, scenes, errors)
  if (verbose) console.log(`${text}\nWrote ${out}`)
  return `${(runLabel ?? "").padEnd(28)} ${text.split("\n").at(-1)}`
}

/** A compact text table: one line per scene, then the means. */
function report(summary: ReturnType<typeof benchResult>["summary"], scenes: BenchScene[], errors: { label: string; message: string }[]): string {
  const f = (x: number, d = 2) => x.toFixed(d).padStart(6)
  const rows = scenes.map((s) => {
    const a = s.variants.auto.score
    const k = s.variants.knownCount.score
    return `${s.label.padEnd(8)} score ${f(a.score, 1)} known ${f(k.score, 1)} | bF1 ${f(a.boundaries.f1)} lF1 ${f(a.lines.f1)} lines ${String(a.lines.predicted).padStart(3)}/${String(a.lines.truth).padEnd(3)} cov ${f(a.coverage.iou)} | DER ${f(a.speakers.der)} DERk ${f(k.speakers.der)} spk ${a.speakers.predictedCount}/${a.speakers.truthCount} | WER ${f(a.text.wer)}`
  })
  const m = summary.mean
  return [
    ...rows,
    ...errors.map((e) => `${e.label} FAILED: ${e.message}`),
    `MEAN     score ${f(summary.meanScore.auto, 1)} known ${f(summary.meanScore.knownCount, 1)} | bF1 ${f(m["auto.boundaries.f1"])} lF1 ${f(m["auto.lines.f1"])} cov ${f(m["auto.coverage.iou"])} | DER ${f(m["auto.speakers.der"])} DERk ${f(m["knownCount.speakers.der"])} | WER ${f(m["auto.text.wer"])} | oracle acc ${f(m["oracleLines.knownCount.speakers.speakerAccuracy"])}`,
  ].join("\n")
}

function mergeRules(over: Partial<{ [K in keyof BenchRules]: Partial<BenchRules[K]> }>): BenchRules {
  return {
    speech: { ...DEFAULT_SPEECH_DETECTION, ...over.speech },
    lines: { ...SCRIPT_RULES.lines, ...over.lines },
    speakers: { ...SCRIPT_RULES.speakers, ...over.speakers },
  }
}

let separatorSession: Promise<ort.InferenceSession> | null = null
function separator(): Promise<ort.InferenceSession> {
  separatorSession ??= (async () => {
    const file = join(CACHE, "htdemucs_embedded.onnx")
    if (!existsSync(file)) {
      const response = await fetch(SEPARATOR_MODEL_URL)
      if (!response.ok) throw new Error(`Couldn't download the voice separator (${response.status}).`)
      writeFileSync(file, new Uint8Array(await response.arrayBuffer()))
    }
    return ort.InferenceSession.create(file)
  })()
  return separatorSession
}

/** Decodes media bytes to interleaved float32 with ffmpeg. */
function decode(bytes: Uint8Array, channels: number, rate: number, dir: string, name: string): Float32Array {
  const input = join(dir, name)
  if (!existsSync(input)) writeFileSync(input, bytes)
  const out = execFileSync("ffmpeg", ["-v", "error", "-i", input, "-f", "f32le", "-ac", String(channels), "-ar", String(rate), "-"], { maxBuffer: 1 << 30 })
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength))
}

/** Interleaved stereo 44.1 kHz float32 to 16 kHz mono, with ffmpeg. */
function resample(interleaved: Float32Array, dir: string): Float32Array {
  const input = join(dir, "voices44.f32")
  writeFileSync(input, Buffer.from(interleaved.buffer))
  const out = execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", "44100", "-ac", "2", "-i", input, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "-"], {
    maxBuffer: 1 << 30,
  })
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength))
}

async function cachedF32(file: string, make: () => Promise<Float32Array>): Promise<Float32Array> {
  if (existsSync(file)) {
    const b = readFileSync(file)
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  }
  const data = await make()
  writeFileSync(file, Buffer.from(data.buffer, data.byteOffset, data.byteLength))
  return data
}

async function cachedJson<T>(file: string, make: () => Promise<T>): Promise<T> {
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T
  const data = await make()
  writeFileSync(file, JSON.stringify(data))
  return data
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12)
}
