/**
 * The automatic scene maker's script step, after the models have run: from
 * Whisper's words and the detected speech to lines with a
 * speaker each. One function, used by the real thing (the worker's
 * writeScript), the debug view and the benchmarks (browser and Node), so
 * whatever the benchmark measures is exactly what ships.
 *
 * Voice prints come from a function passed in (the worker's models, or a
 * cache in benchmarks), as they need a model.
 */

import type { TimeRange } from "../detect-speech"
import {
  buildLines,
  cleanWordsTraced,
  clusterSpeakersTraced,
  LINE_RULES,
  mergeSameSpeaker,
  SPEAKER_RULES,
  type CleanedWords,
  type ClusterTrace,
  type LineRules,
  type ScriptLine,
  type SpeakerRules,
  type Word,
} from "./script-lines"

export interface ScriptRules {
  lines: LineRules
  speakers: SpeakerRules
}

export const SCRIPT_RULES: ScriptRules = { lines: LINE_RULES, speakers: SPEAKER_RULES }

export interface ScriptInput {
  words: readonly Word[]
  /** Where there's sound in the voices stem. */
  speech: readonly TimeRange[]
  durationSec: number
}

/** A voice print for each range (null where none could be made). */
export type PrintMaker = (ranges: readonly TimeRange[]) => Promise<(Float32Array | null)[]>

export interface MadeScript {
  lines: (ScriptLine & { speaker: number })[]
  /** The lines before same-speaker neighbours merged: what was voice-printed and clustered. */
  units: (ScriptLine & { speaker: number })[]
  /** How many speakers. */
  speakers: number
  /** For the debug view and benchmarks; clusterTrace and prints are per unit. */
  cleaned: CleanedWords
  clusterTrace: ClusterTrace
  prints: (Float32Array | null)[]
}

export async function makeScript(input: ScriptInput, speakerCount: number | null, prints: PrintMaker, rules: ScriptRules = SCRIPT_RULES): Promise<MadeScript> {
  const { words, speech, durationSec } = input
  const cleaned = cleanWordsTraced(words, speech, durationSec, rules.lines)
  const lines = buildLines(cleaned.kept, speech, durationSec, rules.lines)
  const linePrints = await prints(lines)
  const { speakers, trace } = clusterSpeakersTraced(
    lines.map((l, i) => ({ embedding: linePrints[i], durationSec: l.end - l.start })),
    speakerCount,
    rules.speakers,
  )
  const units = lines.map((l, i) => ({ ...l, speaker: speakers[i] }))
  return {
    lines: mergeSameSpeaker(units, rules.lines).lines,
    units,
    speakers: speakers.length ? Math.max(...speakers) + 1 : 0,
    cleaned,
    clusterTrace: trace,
    prints: linePrints,
  }
}

/** Wraps a PrintMaker so a range already printed (to the millisecond) isn't printed again. */
export function cachedPrints(maker: PrintMaker, cache = new Map<string, Float32Array | null>()): PrintMaker {
  return async (ranges) => {
    const key = (r: TimeRange) => `${r.start.toFixed(3)}-${r.end.toFixed(3)}`
    const missing = ranges.filter((r) => !cache.has(key(r)))
    if (missing.length) {
      const made = await maker(missing)
      missing.forEach((r, i) => cache.set(key(r), made[i]))
    }
    return ranges.map((r) => cache.get(key(r)) ?? null)
  }
}
