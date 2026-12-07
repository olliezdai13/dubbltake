/**
 * Turns a speech model's output into a scene's lines and roles, for the
 * automatic scene maker (auto-scene.ts). Pure functions over plain data, so
 * they run in the worker and in tests.
 *
 * - Words (from Whisper, with timestamps) are grouped into lines: a new line
 *   starts at every sentence end, a pause, or once a line has run long.
 *   Neighbouring lines by the same speaker merge back afterwards
 *   (mergeSameSpeaker), so lines follow who is speaking.
 * - Words with no sound under them in the voices stem are dropped, which
 *   removes the phrases Whisper sometimes invents over silence.
 * - Lines are then grouped into speakers by their voice embeddings, with
 *   average-linkage clustering on cosine similarity.
 */

import type { TimeRange } from "../detect-speech"

export interface Word {
  text: string
  start: number
  end: number
}

export interface ScriptLine {
  start: number
  end: number
  text: string
  /** Why this line starts where it does (for the debug view). */
  reason: string
}

export const LINE_RULES = {
  /** A pause at least this long always starts a new line. */
  maxPauseSec: 0.5,
  /**
   * After a full stop (or ? or !), a pause this long starts a new line. 0:
   * every sentence is its own line to start with, so a quick reply by
   * someone else isn't lumped in; same-speaker neighbours merge back later.
   */
  sentencePauseSec: 0,
  /** A line this long splits at its next comma or full stop... */
  softMaxSec: 7,
  /** ...and one this long splits at the next word, whatever it is. */
  hardMaxSec: 12,
  /** Room left around the words, so their edges aren't clipped. People mark lines starting well before the first word (benchmark: start 0.6 s, end 0.1 s scored best). */
  padStartSec: 0.6,
  padEndSec: 0.1,
  /** How far a line's end may stretch to the end of the sound it sits in. */
  maxEndStretchSec: 0.5,
  /** A word counts as heard if it's within this of detected speech. */
  speechSlackSec: 0.25,
  /** No word lasts longer: Whisper sometimes stretches a window's last word to the window's end. */
  maxWordSec: 2,
  /**
   * After speakers are found, neighbouring lines by the same speaker merge
   * into one if the gap between them is at most this (0 turns merging off)...
   */
  mergeGapSec: 0.5,
  /** ...and the merged line is no longer than this. */
  mergeMaxSec: 8,
} as const

export type LineRules = { [K in keyof typeof LINE_RULES]: number }

export interface CleanedWords {
  kept: Word[]
  /** Words thrown out, with the original word and why (for the debug view). */
  dropped: { word: Word; reason: string }[]
}

/** Cleans timestamps and text, and drops words that sit over silence. */
export function cleanWords(words: readonly Word[], speech: readonly TimeRange[], durationSec: number, rules: LineRules = LINE_RULES): Word[] {
  return cleanWordsTraced(words, speech, durationSec, rules).kept
}

/** cleanWords, also saying which words were dropped and why. */
export function cleanWordsTraced(words: readonly Word[], speech: readonly TimeRange[], durationSec: number, rules: LineRules = LINE_RULES): CleanedWords {
  const kept: Word[] = []
  const dropped: CleanedWords["dropped"] = []
  for (const w of words) {
    const drop = (reason: string) => dropped.push({ word: w, reason })
    const text = w.text.replace(/\s+/g, " ")
    if (!text.trim()) {
      drop("empty")
      continue
    }
    let start = Number.isFinite(w.start) ? w.start : NaN
    let end = Number.isFinite(w.end) ? w.end : start
    if (!Number.isFinite(start)) {
      drop("no start time")
      continue
    }
    if (end < start) [start, end] = [end, start]
    start = clamp(start, 0, durationSec)
    end = clamp(Math.min(Math.max(end, start + 0.05), start + rules.maxWordSec), 0, durationSec)
    if (end <= start) {
      drop("outside the scene")
      continue
    }
    const slack = rules.speechSlackSec
    if (!speech.some((r) => r.start - slack < end && r.end + slack > start)) {
      drop("no sound under it")
      continue
    }
    kept.push({ text, start, end })
  }
  return { kept: kept.sort((a, b) => a.start - b.start), dropped }
}

const SENTENCE_END = /[.?!…]["')\]]*$/
const CLAUSE_END = /[,;:.?!…]["')\]]*$/

/** Why a line breaks before `word`, or null if it carries on. */
export function breakBefore(word: Word, current: readonly Word[], rules: LineRules = LINE_RULES): string | null {
  const prev = current.at(-1)
  if (!prev) return null
  const pause = word.start - prev.end
  const length = word.end - current[0].start
  const prevText = prev.text.trim()
  if (pause >= rules.maxPauseSec) return `pause ${pause.toFixed(2)} s`
  if (SENTENCE_END.test(prevText) && pause >= rules.sentencePauseSec) return `sentence end, pause ${pause.toFixed(2)} s`
  if (length > rules.softMaxSec && CLAUSE_END.test(prevText)) return `long (${length.toFixed(1)} s), at punctuation`
  if (length > rules.hardMaxSec) return `too long (${length.toFixed(1)} s)`
  return null
}

/** Groups cleaned words into lines, with padded and stretched edges. */
export function buildLines(words: readonly Word[], speech: readonly TimeRange[], durationSec: number, rules: LineRules = LINE_RULES): ScriptLine[] {
  const groups: { words: Word[]; reason: string }[] = []
  let current: Word[] = []
  let reason = "first words"
  for (const word of words) {
    const split = breakBefore(word, current, rules)
    if (split) {
      groups.push({ words: current, reason })
      current = []
      reason = split
    }
    current.push(word)
  }
  if (current.length) groups.push({ words: current, reason })

  const lines: ScriptLine[] = groups.map((group) => {
    const first = group.words[0]
    const last = group.words.at(-1)!
    // Whisper often ends a word early: stretch to the end of the sound it's in, a little.
    const sound = speech.find((r) => r.start <= last.end && r.end >= last.end)
    const heardEnd = sound ? Math.min(sound.end, last.end + rules.maxEndStretchSec) : last.end
    return {
      start: Math.max(0, first.start - rules.padStartSec),
      end: Math.min(durationSec, Math.max(heardEnd, last.end + rules.padEndSec)),
      text: joinWords(group.words),
      reason: group.reason,
    }
  })

  // Neighbours whose padding overlaps meet halfway between their words.
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]
    const line = lines[i]
    if (line.start < prev.end) {
      const prevWordsEnd = groups[i - 1].words.at(-1)!.end
      const wordsStart = groups[i].words[0].start
      const mid = wordsStart >= prevWordsEnd ? (prevWordsEnd + wordsStart) / 2 : wordsStart
      prev.end = Math.max(prevWordsEnd, Math.min(prev.end, mid))
      line.start = Math.min(wordsStart, Math.max(line.start, mid))
    }
  }
  return lines.filter((l) => l.end > l.start)
}

/** Whisper's word pieces carry their own leading spaces. */
export function joinWords(words: readonly Word[]): string {
  return words
    .map((w) => w.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Merges neighbouring lines by the same speaker (see LINE_RULES.mergeGapSec).
 * Lines must be in time order. Returns the merged lines and, for each, the
 * indices of the lines it was made from.
 */
export function mergeSameSpeaker<L extends ScriptLine & { speaker: number }>(lines: readonly L[], rules: LineRules = LINE_RULES): { lines: L[]; from: number[][] } {
  const out: L[] = []
  const from: number[][] = []
  for (const [i, line] of lines.entries()) {
    const prev = out.at(-1)
    if (
      prev &&
      rules.mergeGapSec > 0 &&
      prev.speaker === line.speaker &&
      line.start - prev.end <= rules.mergeGapSec &&
      Math.max(prev.end, line.end) - prev.start <= rules.mergeMaxSec
    ) {
      out[out.length - 1] = { ...prev, end: Math.max(prev.end, line.end), text: `${prev.text} ${line.text}`.trim() }
      from[from.length - 1].push(i)
    } else {
      out.push(line)
      from.push([i])
    }
  }
  return { lines: out, from }
}

// --- Speakers ---

export const SPEAKER_RULES = {
  /**
   * Two groups of lines are one speaker if their voices are at least this
   * similar (cosine, average linkage). Tuned on acted film dialogue, where
   * one voice's lines score about 0.45 to 0.7 and different voices 0.15 to 0.4.
   */
  sameSpeakerSimilarity: 0.4,
  /** Lines shorter than this have unreliable embeddings: they join the closest speaker afterwards. */
  minReliableSec: 1.5,
  /**
   * A speaker with less speech than this in all (a shout, a one-off) joins
   * the most similar speaker... Real roles in a scene almost always talk
   * for longer (benchmark: 10 s scored best).
   */
  minSpeakerSec: 10,
  /** ...or less than this share of all the speech, if that's lower, so short scenes can still have several speakers. 1: off. */
  minSpeakerShare: 0.15,
  /** ...if they're at least this similar. Otherwise they're kept apart. */
  joinSimilarity: 0.2,
} as const

export type SpeakerRules = { [K in keyof typeof SPEAKER_RULES]: number }

export interface SpeakerInput {
  /** The line's voice embedding, any length (same for every line). Null if none could be made. */
  embedding: Float32Array | null
  durationSec: number
}

/** One decision the speaker clustering made, for the debug view. Groups are line indices. */
export type ClusterStep =
  | { kind: "merge"; a: number[]; b: number[]; similarity: number }
  | { kind: "stop"; best: number; threshold: number }
  | { kind: "fold"; group: number[]; seconds: number; into: number[]; similarity: number }
  | { kind: "keep-small"; group: number[]; seconds: number; best: number }
  | { kind: "nearest"; line: number; into: number[]; similarity: number }
  | { kind: "neighbour"; line: number; from: number }

export interface ClusterTrace {
  /** Cosine similarity of every pair of lines' voice prints; null where a line has none. */
  similarity: (number | null)[][]
  /** The lines clustered first (long enough to trust); the rest join afterwards. */
  seeds: number[]
  steps: ClusterStep[]
}

/**
 * A speaker index (0, 1, ...) for each line, numbered by first appearance.
 * Lines without an embedding take their previous line's speaker.
 * `count`, when the user knows how many people speak, overrides the
 * similarity rules: groups merge until there are that many.
 */
export function clusterSpeakers(lines: readonly SpeakerInput[], count: number | null = null, rules: SpeakerRules = SPEAKER_RULES): number[] {
  return clusterSpeakersTraced(lines, count, rules).speakers
}

/** clusterSpeakers, also saying how it got there. */
export function clusterSpeakersTraced(
  lines: readonly SpeakerInput[],
  count: number | null = null,
  rules: SpeakerRules = SPEAKER_RULES,
): { speakers: number[]; trace: ClusterTrace } {
  const vectors = lines.map((l) => (l.embedding ? normalise(l.embedding) : null))
  const similarity = vectors.map((a) => vectors.map((b) => (a && b ? dot(a, b) : null)))
  const reliable = lines.map((l, i) => (vectors[i] && l.durationSec >= rules.minReliableSec ? i : -1)).filter((i) => i >= 0)
  // Too few long lines: cluster whatever has an embedding.
  const seeds = reliable.length >= 2 ? reliable : lines.map((_, i) => i).filter((i) => vectors[i])
  const steps: ClusterStep[] = []
  const trace = { similarity, seeds, steps }

  // Average-linkage agglomerative clustering over the seed lines.
  let clusters: number[][] = seeds.map((i) => [i])
  const sim = (a: number[], b: number[]) => {
    let total = 0
    for (const i of a) for (const j of b) total += dot(vectors[i]!, vectors[j]!)
    return total / (a.length * b.length)
  }
  while (clusters.length > (count ?? 1)) {
    let best = -Infinity
    let pair: [number, number] = [0, 0]
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        const s = sim(clusters[a], clusters[b])
        if (s > best) {
          best = s
          pair = [a, b]
        }
      }
    }
    if (count === null && best < rules.sameSpeakerSimilarity) {
      steps.push({ kind: "stop", best, threshold: rules.sameSpeakerSimilarity })
      break
    }
    const [a, b] = pair
    steps.push({ kind: "merge", a: clusters[a], b: clusters[b], similarity: best })
    clusters[a] = [...clusters[a], ...clusters[b]]
    clusters = clusters.filter((_, i) => i !== b)
  }

  // Speakers with hardly any speech join the most similar one, smallest first, so a few shouts don't each get a role.
  const speech = (members: number[]) => members.reduce((t, i) => t + lines[i].durationSec, 0)
  const totalSpeech = lines.reduce((t, l) => t + l.durationSec, 0)
  const minSpeakerSec = Math.min(rules.minSpeakerSec, rules.minSpeakerShare * totalSpeech)
  const closest = (c: number) => {
    let best = -Infinity
    let into = -1
    clusters.forEach((other, o) => {
      if (o === c) return
      const s = sim(clusters[c], other)
      if (s > best) {
        best = s
        into = o
      }
    })
    return { best, into }
  }
  while (count === null) {
    const small = clusters
      .map((members, c) => ({ c, sec: speech(members) }))
      .filter((x) => x.sec < minSpeakerSec)
      .sort((x, y) => x.sec - y.sec)
    let joined = false
    for (const { c, sec } of small) {
      const { best, into } = closest(c)
      if (into < 0 || best < rules.joinSimilarity) continue
      steps.push({ kind: "fold", group: clusters[c], seconds: sec, into: clusters[into], similarity: best })
      clusters[into] = [...clusters[into], ...clusters[c]]
      clusters = clusters.filter((_, i) => i !== c)
      joined = true
      break
    }
    if (!joined) {
      for (const { c, sec } of small) steps.push({ kind: "keep-small", group: clusters[c], seconds: sec, best: closest(c).best })
      break
    }
  }

  const assigned = new Array<number>(lines.length).fill(-1)
  clusters.forEach((members, c) => members.forEach((i) => (assigned[i] = c)))

  // The rest join the cluster whose centroid is nearest.
  const centroids = clusters.map((members) => normalise(sum(members.map((i) => vectors[i]!))))
  for (let i = 0; i < lines.length; i++) {
    if (assigned[i] >= 0 || !vectors[i] || centroids.length === 0) continue
    let best = 0
    centroids.forEach((c, k) => {
      if (dot(c, vectors[i]!) > dot(centroids[best], vectors[i]!)) best = k
    })
    assigned[i] = best
    steps.push({ kind: "nearest", line: i, into: clusters[best], similarity: dot(centroids[best], vectors[i]!) })
  }
  // No embedding: same speaker as the line before (or after, at the start).
  for (let i = 0; i < lines.length; i++) {
    if (assigned[i] < 0 && i > 0 && assigned[i - 1] >= 0) {
      assigned[i] = assigned[i - 1]
      steps.push({ kind: "neighbour", line: i, from: i - 1 })
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (assigned[i] < 0 && i + 1 < lines.length && assigned[i + 1] >= 0) {
      assigned[i] = assigned[i + 1]
      steps.push({ kind: "neighbour", line: i, from: i + 1 })
    }
  }
  if (assigned.some((a) => a < 0)) return { speakers: lines.map(() => 0), trace }

  // Number speakers by when they first speak.
  const order = new Map<number, number>()
  const speakers = assigned.map((a) => {
    if (!order.has(a)) order.set(a, order.size)
    return order.get(a)!
  })
  return { speakers, trace }
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

function normalise(v: Float32Array): Float32Array {
  const n = Math.sqrt(dot(v, v)) || 1
  return v.map((x) => x / n)
}

function sum(vs: Float32Array[]): Float32Array {
  const out = new Float32Array(vs[0].length)
  for (const v of vs) for (let i = 0; i < v.length; i++) out[i] += v[i]
  return out
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

// --- Transcription windows ---

/**
 * Stretches of the scene for the speech model to read, each at most
 * `maxSec` long and cut only at silences, so no word is split and silence
 * (where Whisper tends to invent words) is skipped. A single stretch of
 * speech longer than `maxSec` stays whole; the model chunks it itself.
 */
export function planWindows(speech: readonly TimeRange[], durationSec: number, maxSec = 28, padSec = 0.3): TimeRange[] {
  const windows: TimeRange[] = []
  for (const r of speech) {
    const start = Math.max(0, r.start - padSec)
    const end = Math.min(durationSec, r.end + padSec)
    const last = windows.at(-1)
    if (last && end - last.start <= maxSec) last.end = Math.max(last.end, end)
    else windows.push({ start: last ? Math.max(start, last.end) : start, end })
  }
  return windows.filter((w) => w.end > w.start)
}
