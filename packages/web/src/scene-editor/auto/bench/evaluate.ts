/**
 * Scores one scene for the benchmarks (browser: bench.ts, Node:
 * autobench.run.ts), given what the models made: runs the script step
 * (make-script.ts) with and without the speaker count, plus the
 * "oracle lines" check, and gathers the debug data. Environment-agnostic:
 * voice prints come from the function passed in.
 *
 * Variants scored per scene:
 * - auto: exactly what "Just a video" does (speaker count unknown).
 * - knownCount: the same, told the truth's number of speakers.
 * - oracleLines: voice prints made on the truth's own line boundaries, then
 *   clustered (both ways). Isolates speaker attribution from line splitting:
 *   if this is bad too, the voice prints can't tell the voices apart.
 */

import type { SceneManifest } from "@dubbltake/shared"
import type { SpeechDetectionOptions, TimeRange } from "../../detect-speech"
import { cachedPrints, makeScript, type PrintMaker } from "../make-script"
import type { Backend } from "../protocol"
import { clusterSpeakersTraced, type ClusterStep, type LineRules, type SpeakerRules, type Word } from "../script-lines"
import { BOUNDARY_TOLERANCE_SEC, LINE_MATCH_IOU, SCORE_WEIGHTS, scoreScene, type PredictedLine, type SceneScore, type TruthLine } from "./score"

export const BENCH_FORMAT = "dubbltake-autobench/1"

export interface BenchRules {
  speech: SpeechDetectionOptions
  lines: LineRules
  speakers: SpeakerRules
}

export interface BenchVariant {
  predicted: (PredictedLine & { reason?: string })[]
  score: SceneScore
  clusterSteps: ClusterStep[]
}

export interface BenchScene {
  label: string
  fileName: string
  durationSec: number
  truth: { roles: { id: string; name: string; lines: number }[]; lines: TruthLine[] }
  backends: { separator: Backend | "cpu"; whisper: Backend | "cpu" }
  timingsMs: Record<string, number>
  variants: {
    auto: BenchVariant
    knownCount: BenchVariant
    oracleLines: { auto: BenchVariant; knownCount: BenchVariant }
  }
  diagnostics: {
    /** Scale-invariant SDR (dB) of our voices against the .dubbl's voices stem, mono 16 kHz. Higher is closer. */
    voicesVsReferenceSiSdrDb: number | null
    speech: TimeRange[]
    windows: TimeRange[]
    words: { text: string; start: number; end: number; dropped: string | null }[]
    /** Voice-print cosine similarity between predicted lines (auto variant's lines). */
    similarity: (number | null)[][]
    /** The same between truth lines (oracleLines). */
    truthSimilarity: (number | null)[][]
  }
}

export interface BenchResult {
  format: typeof BENCH_FORMAT
  generatedAt: string
  environment: { userAgent: string; crossOriginIsolated: boolean }
  config: {
    rules: BenchRules
    scoring: { weights: typeof SCORE_WEIGHTS; boundaryToleranceSec: number; lineMatchIou: number }
    metricNotes: string
  }
  summary: {
    scenes: number
    meanScore: { auto: number; knownCount: number }
    mean: Record<string, number>
    perScene: { label: string; fileName: string; auto: number; knownCount: number; truthSpeakers: number; predictedSpeakers: number }[]
  }
  scenes: BenchScene[]
  errors: { label: string; fileName: string; message: string }[]
}

const METRIC_NOTES =
  "score 0-100 = 100*(0.25*boundaries.f1 + 0.25*lines.f1 + 0.3*max(0,1-speakers.der) + 0.2*max(0,1-text.wer)). " +
  "boundaries: line starts/ends matched within boundaryToleranceSec. lines: one-to-one by IoU, match needs IoU>=lineMatchIou. " +
  "speakers.der: (missed+falseAlarm+confusion)/truth speech after optimal speaker mapping; speakerAccuracy ignores missed/false alarm. " +
  "text.wer over the whole script in time order. All times in seconds."

export interface SceneAnalysis {
  label: string
  fileName: string
  manifest: SceneManifest
  durationSec: number
  /** Where there's sound in the voices stem, and what the models made of it. */
  speech: TimeRange[]
  windows: TimeRange[]
  words: Word[]
  backends: { separator: Backend | "cpu"; whisper: Backend | "cpu" }
  timingsMs: Record<string, number>
  voicesVsReferenceSiSdrDb: number | null
}

export async function evaluateScene(a: SceneAnalysis, rules: BenchRules, printMaker: PrintMaker): Promise<BenchScene> {
  const prints = cachedPrints(printMaker)
  const truth = truthOf(a.manifest)
  const input = { words: a.words, speech: a.speech, durationSec: a.durationSec }
  const scriptRules = { lines: rules.lines, speakers: rules.speakers }
  const truthCount = new Set(truth.lines.map((l) => l.speaker)).size

  const variant = async (count: number | null) => {
    const made = await makeScript(input, count, prints, scriptRules)
    const predicted = made.lines.map((l) => ({ start: round(l.start), end: round(l.end), speaker: l.speaker, text: l.text, reason: l.reason }))
    return { made, variant: { predicted, score: scoreScene(truth.lines, predicted, a.durationSec), clusterSteps: made.clusterTrace.steps } }
  }
  const auto = await variant(null)
  const known = await variant(truthCount)

  const truthPrints = await prints(truth.lines)
  const oracle = (count: number | null): BenchVariant => {
    const { speakers, trace } = clusterSpeakersTraced(
      truth.lines.map((l, i) => ({ embedding: truthPrints[i], durationSec: l.end - l.start })),
      count,
      rules.speakers,
    )
    const predicted = truth.lines.map((l, i) => ({ start: l.start, end: l.end, speaker: speakers[i], text: l.text }))
    return { predicted, score: scoreScene(truth.lines, predicted, a.durationSec), clusterSteps: trace.steps }
  }
  const similarity = (list: (Float32Array | null)[]) =>
    clusterSpeakersTraced(list.map((embedding) => ({ embedding, durationSec: 1 }))).trace.similarity.map((row) => row.map((v) => (v === null ? null : round(v))))

  return {
    label: a.label,
    fileName: a.fileName,
    durationSec: round(a.durationSec),
    truth: {
      roles: a.manifest.roles.map((r) => ({ id: r.id, name: r.name, lines: a.manifest.clips.filter((c) => c.roleId === r.id).length })),
      lines: truth.lines,
    },
    backends: a.backends,
    timingsMs: a.timingsMs,
    variants: {
      auto: auto.variant,
      knownCount: known.variant,
      oracleLines: { auto: oracle(null), knownCount: oracle(truthCount) },
    },
    diagnostics: {
      voicesVsReferenceSiSdrDb: a.voicesVsReferenceSiSdrDb,
      speech: a.speech.map((r) => ({ start: round(r.start), end: round(r.end) })),
      windows: a.windows.map((w) => ({ start: round(w.start), end: round(w.end) })),
      words: a.words.map((w) => ({
        text: w.text,
        start: round(w.start),
        end: round(w.end),
        dropped: auto.made.cleaned.dropped.find((d) => d.word === w)?.reason ?? null,
      })),
      similarity: similarity(auto.made.prints),
      truthSimilarity: similarity(truthPrints),
    },
  }
}

/** The whole result file from the scenes scored. */
export function benchResult(
  scenes: BenchScene[],
  errors: BenchResult["errors"],
  rules: BenchRules,
  environment: BenchResult["environment"],
): BenchResult {
  return {
    format: BENCH_FORMAT,
    generatedAt: new Date().toISOString(),
    environment,
    config: {
      rules,
      scoring: { weights: SCORE_WEIGHTS, boundaryToleranceSec: BOUNDARY_TOLERANCE_SEC, lineMatchIou: LINE_MATCH_IOU },
      metricNotes: METRIC_NOTES,
    },
    summary: summarise(scenes),
    scenes,
    errors,
  }
}

/** Scale-invariant SDR (dB) of `ours` against `ref`, over their common length; null if undefined. */
export function siSdr(ref: Float32Array, ours: Float32Array): number | null {
  const n = Math.min(ref.length, ours.length)
  let dot = 0
  let refEnergy = 0
  for (let i = 0; i < n; i++) {
    dot += ours[i] * ref[i]
    refEnergy += ref[i] * ref[i]
  }
  if (refEnergy === 0) return null
  const scale = dot / refEnergy
  let target = 0
  let noise = 0
  for (let i = 0; i < n; i++) {
    const t = scale * ref[i]
    target += t * t
    noise += (ours[i] - t) ** 2
  }
  return noise > 0 ? round(10 * Math.log10(target / noise), 2) : null
}

/** The truth: the .dubbl's lines, speakers named by role (made unique). */
export function truthOf(manifest: SceneManifest): { lines: TruthLine[] } {
  const names = new Map<string, string>()
  for (const r of manifest.roles) {
    const taken = [...names.values()].includes(r.name)
    names.set(r.id, taken ? `${r.name} (${r.id})` : r.name)
  }
  const lines = [...manifest.clips]
    .sort((a, b) => a.startMs - b.startMs)
    .map((c) => ({ start: c.startMs / 1000, end: c.endMs / 1000, speaker: names.get(c.roleId) ?? c.roleId, text: c.line }))
  return { lines }
}

function summarise(scenes: BenchScene[]): BenchResult["summary"] {
  const mean = (pick: (s: BenchScene) => number) => (scenes.length ? round(scenes.reduce((t, s) => t + pick(s), 0) / scenes.length, 3) : 0)
  return {
    scenes: scenes.length,
    meanScore: { auto: mean((s) => s.variants.auto.score.score), knownCount: mean((s) => s.variants.knownCount.score.score) },
    mean: {
      "auto.boundaries.f1": mean((s) => s.variants.auto.score.boundaries.f1),
      "auto.lines.f1": mean((s) => s.variants.auto.score.lines.f1),
      "auto.lines.meanIou": mean((s) => s.variants.auto.score.lines.meanIou),
      "auto.coverage.iou": mean((s) => s.variants.auto.score.coverage.iou),
      "auto.speakers.der": mean((s) => s.variants.auto.score.speakers.der),
      "auto.speakers.speakerAccuracy": mean((s) => s.variants.auto.score.speakers.speakerAccuracy),
      "knownCount.speakers.der": mean((s) => s.variants.knownCount.score.speakers.der),
      "knownCount.speakers.speakerAccuracy": mean((s) => s.variants.knownCount.score.speakers.speakerAccuracy),
      "oracleLines.auto.speakers.speakerAccuracy": mean((s) => s.variants.oracleLines.auto.score.speakers.speakerAccuracy),
      "oracleLines.knownCount.speakers.speakerAccuracy": mean((s) => s.variants.oracleLines.knownCount.score.speakers.speakerAccuracy),
      "auto.text.wer": mean((s) => s.variants.auto.score.text.wer),
    },
    perScene: scenes.map((s) => ({
      label: s.label,
      fileName: s.fileName,
      auto: s.variants.auto.score.score,
      knownCount: s.variants.knownCount.score.score,
      truthSpeakers: s.variants.auto.score.speakers.truthCount,
      predictedSpeakers: s.variants.auto.score.speakers.predictedCount,
    })),
  }
}

function round(x: number, digits = 3): number {
  const k = 10 ** digits
  return Math.round(x * k) / k
}
