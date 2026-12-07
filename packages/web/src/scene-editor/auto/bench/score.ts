/**
 * Scores the automatic scene maker against a hand-made scene, taken as the
 * truth (a .dubbl made in the editor). Pure, so it runs anywhere and is
 * unit-tested. All times are in seconds.
 *
 * Metrics (each 0 to 1 unless noted):
 *
 * - coverage: where anyone speaks, frame by frame (10 ms). Precision is the
 *   share of predicted line time that is truth line time; recall the reverse.
 * - boundaries: every line start and end, matched one-to-one to the truth's
 *   within BOUNDARY_TOLERANCE_SEC. Precision, recall, F1 and mean offset.
 * - lines: predicted lines matched one-to-one to truth lines by overlap
 *   (IoU), greedily from the best pair. A match needs IoU >= 0.5. Precision,
 *   recall, F1 and mean IoU per truth line.
 * - speakers: predicted speakers mapped one-to-one to truth roles to
 *   maximise shared time, then a diarization error rate over truth speech:
 *   (missed + false alarm + confusion) / truth speech. Can exceed 1.
 *   speakerAccuracy is the share of truth speech covered by a prediction
 *   that has the right (mapped) speaker, so it ignores segmentation misses.
 * - text: word error rate of the whole script (words in time order,
 *   lowercase, punctuation stripped). Can exceed 1.
 * - score: 0 to 100, a weighted blend (SCORE_WEIGHTS).
 */

export interface TruthLine {
  start: number
  end: number
  /** Role id or name; any stable key. */
  speaker: string
  text: string
}

export interface PredictedLine {
  start: number
  end: number
  speaker: number
  text: string
}

export const BOUNDARY_TOLERANCE_SEC = 0.35
export const LINE_MATCH_IOU = 0.5
const FRAME_SEC = 0.01

export const SCORE_WEIGHTS = { boundaryF1: 0.25, lineF1: 0.25, speaker: 0.3, text: 0.2 } as const

export interface SceneScore {
  score: number
  coverage: { precision: number; recall: number; iou: number }
  boundaries: { precision: number; recall: number; f1: number; meanOffsetSec: number | null; truth: number; predicted: number }
  lines: {
    precision: number
    recall: number
    f1: number
    meanIou: number
    truth: number
    predicted: number
    /** Each truth line (by index) and the predicted line it matched, with the IoU; null if none. */
    matches: { truth: number; predicted: number | null; iou: number }[]
  }
  speakers: {
    der: number
    missedSec: number
    falseAlarmSec: number
    confusionSec: number
    truthSpeechSec: number
    speakerAccuracy: number
    truthCount: number
    predictedCount: number
    /** Predicted speaker index -> truth speaker key, as mapped. */
    mapping: Record<string, string>
  }
  text: { wer: number; truthWords: number; predictedWords: number; substitutions: number; insertions: number; deletions: number }
}

export function scoreScene(truth: readonly TruthLine[], predicted: readonly PredictedLine[], durationSec: number): SceneScore {
  const frames = Math.max(1, Math.ceil(durationSec / FRAME_SEC))
  const coverage = scoreCoverage(truth, predicted, frames)
  const boundaries = scoreBoundaries(truth, predicted)
  const lines = scoreLines(truth, predicted)
  const speakers = scoreSpeakers(truth, predicted, frames)
  const text = scoreText(truth, predicted)
  const w = SCORE_WEIGHTS
  const score =
    100 *
    (w.boundaryF1 * boundaries.f1 + w.lineF1 * lines.f1 + w.speaker * Math.max(0, 1 - speakers.der) + w.text * Math.max(0, 1 - text.wer))
  return { score: round(score, 1), coverage, boundaries, lines, speakers, text }
}

// --- Coverage ---

function mask(ranges: readonly { start: number; end: number }[], frames: number): Uint8Array {
  const m = new Uint8Array(frames)
  for (const r of ranges) {
    const a = Math.max(0, Math.floor(r.start / FRAME_SEC))
    const b = Math.min(frames, Math.ceil(r.end / FRAME_SEC))
    m.fill(1, a, b)
  }
  return m
}

function scoreCoverage(truth: readonly TruthLine[], predicted: readonly PredictedLine[], frames: number): SceneScore["coverage"] {
  const t = mask(truth, frames)
  const p = mask(predicted, frames)
  let both = 0
  let tc = 0
  let pc = 0
  for (let i = 0; i < frames; i++) {
    both += t[i] & p[i]
    tc += t[i]
    pc += p[i]
  }
  const union = tc + pc - both
  return { precision: ratio(both, pc), recall: ratio(both, tc), iou: ratio(both, union) }
}

// --- Boundaries ---

export function scoreBoundaries(truth: readonly { start: number; end: number }[], predicted: readonly { start: number; end: number }[]): SceneScore["boundaries"] {
  const points = (lines: readonly { start: number; end: number }[]) => dedupe(lines.flatMap((l) => [l.start, l.end]).sort((a, b) => a - b), 0.05)
  const t = points(truth)
  const p = points(predicted)
  // Closest pairs first, each point used once.
  const pairs: { i: number; j: number; d: number }[] = []
  for (let i = 0; i < t.length; i++) for (let j = 0; j < p.length; j++) {
    const d = Math.abs(t[i] - p[j])
    if (d <= BOUNDARY_TOLERANCE_SEC) pairs.push({ i, j, d })
  }
  pairs.sort((a, b) => a.d - b.d)
  const usedT = new Set<number>()
  const usedP = new Set<number>()
  let offset = 0
  for (const { i, j, d } of pairs) {
    if (usedT.has(i) || usedP.has(j)) continue
    usedT.add(i)
    usedP.add(j)
    offset += d
  }
  const matched = usedT.size
  const precision = ratio(matched, p.length)
  const recall = ratio(matched, t.length)
  return {
    precision,
    recall,
    f1: f1(precision, recall),
    meanOffsetSec: matched ? round(offset / matched, 3) : null,
    truth: t.length,
    predicted: p.length,
  }
}

function dedupe(sorted: number[], within: number): number[] {
  const out: number[] = []
  for (const x of sorted) if (out.length === 0 || x - out[out.length - 1] > within) out.push(x)
  return out
}

// --- Lines ---

export function iou(a: { start: number; end: number }, b: { start: number; end: number }): number {
  const inter = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))
  const union = Math.max(a.end, b.end) - Math.min(a.start, b.start)
  return union > 0 ? inter / union : 0
}

function scoreLines(truth: readonly TruthLine[], predicted: readonly PredictedLine[]): SceneScore["lines"] {
  const pairs: { i: number; j: number; v: number }[] = []
  truth.forEach((t, i) =>
    predicted.forEach((p, j) => {
      const v = iou(t, p)
      if (v > 0) pairs.push({ i, j, v })
    }),
  )
  pairs.sort((a, b) => b.v - a.v)
  const matchOf = new Map<number, { j: number; v: number }>()
  const usedP = new Set<number>()
  for (const { i, j, v } of pairs) {
    if (matchOf.has(i) || usedP.has(j)) continue
    matchOf.set(i, { j, v })
    usedP.add(j)
  }
  const good = [...matchOf.values()].filter((m) => m.v >= LINE_MATCH_IOU).length
  const precision = ratio(good, predicted.length)
  const recall = ratio(good, truth.length)
  const meanIou = truth.length ? [...matchOf.values()].reduce((s, m) => s + m.v, 0) / truth.length : 0
  return {
    precision,
    recall,
    f1: f1(precision, recall),
    meanIou: round(meanIou, 3),
    truth: truth.length,
    predicted: predicted.length,
    matches: truth.map((_, i) => {
      const m = matchOf.get(i)
      return { truth: i, predicted: m ? m.j : null, iou: m ? round(m.v, 3) : 0 }
    }),
  }
}

// --- Speakers ---

function scoreSpeakers(truth: readonly TruthLine[], predicted: readonly PredictedLine[], frames: number): SceneScore["speakers"] {
  const truthKeys = [...new Set(truth.map((t) => t.speaker))]
  const predKeys = [...new Set(predicted.map((p) => p.speaker))].sort((a, b) => a - b)
  // Who speaks in each frame: the set of truth speakers, and the predicted speaker (first line covering it).
  const truthAt: Set<string>[] = Array.from({ length: frames }, () => new Set())
  for (const t of truth) for (let f = frameOf(t.start); f < Math.min(frames, frameEnd(t.end)); f++) truthAt[f].add(t.speaker)
  const predAt = new Int32Array(frames).fill(-1)
  for (const p of predicted) for (let f = frameOf(p.start); f < Math.min(frames, frameEnd(p.end)); f++) if (predAt[f] < 0) predAt[f] = p.speaker

  // Shared frames per (predicted, truth) pair, then the one-to-one mapping that shares the most.
  const shared = predKeys.map(() => truthKeys.map(() => 0))
  for (let f = 0; f < frames; f++) {
    if (predAt[f] < 0) continue
    const pi = predKeys.indexOf(predAt[f])
    for (const k of truthAt[f]) shared[pi][truthKeys.indexOf(k)]++
  }
  const assignment = bestAssignment(shared)
  const mapping: Record<string, string> = {}
  assignment.forEach((ti, pi) => {
    if (ti >= 0) mapping[String(predKeys[pi])] = truthKeys[ti]
  })

  let truthFrames = 0
  let missed = 0
  let falseAlarm = 0
  let confusion = 0
  let covered = 0
  let correct = 0
  for (let f = 0; f < frames; f++) {
    const hasTruth = truthAt[f].size > 0
    const p = predAt[f]
    if (hasTruth) truthFrames++
    if (hasTruth && p < 0) missed++
    else if (!hasTruth && p >= 0) falseAlarm++
    else if (hasTruth && p >= 0) {
      covered++
      const mapped = mapping[String(p)]
      if (mapped !== undefined && truthAt[f].has(mapped)) correct++
      else confusion++
    }
  }
  return {
    der: round(ratio(missed + falseAlarm + confusion, truthFrames), 3),
    missedSec: round(missed * FRAME_SEC, 2),
    falseAlarmSec: round(falseAlarm * FRAME_SEC, 2),
    confusionSec: round(confusion * FRAME_SEC, 2),
    truthSpeechSec: round(truthFrames * FRAME_SEC, 2),
    speakerAccuracy: round(ratio(correct, covered), 3),
    truthCount: truthKeys.length,
    predictedCount: predKeys.length,
    mapping,
  }
}

/**
 * For each row, the column it's assigned (or -1), one-to-one, maximising the
 * total. Exact by search for small tables (up to 8 rows), greedy beyond.
 */
export function bestAssignment(table: number[][]): number[] {
  const rows = table.length
  const cols = rows ? table[0].length : 0
  if (rows === 0) return []
  if (rows <= 8 && cols <= 8) {
    let best = -1
    let bestPick: number[] = []
    const pick = new Array<number>(rows).fill(-1)
    const used = new Array<boolean>(cols).fill(false)
    const search = (r: number, total: number) => {
      if (r === rows) {
        if (total > best) {
          best = total
          bestPick = [...pick]
        }
        return
      }
      pick[r] = -1
      search(r + 1, total)
      for (let c = 0; c < cols; c++) {
        if (used[c]) continue
        used[c] = true
        pick[r] = c
        search(r + 1, total + table[r][c])
        used[c] = false
      }
      pick[r] = -1
    }
    search(0, 0)
    return bestPick
  }
  const pairs = table.flatMap((row, r) => row.map((v, c) => ({ r, c, v }))).sort((a, b) => b.v - a.v)
  const out = new Array<number>(rows).fill(-1)
  const usedC = new Set<number>()
  for (const { r, c, v } of pairs) {
    if (v <= 0 || out[r] >= 0 || usedC.has(c)) continue
    out[r] = c
    usedC.add(c)
  }
  return out
}

const frameOf = (sec: number) => Math.max(0, Math.floor(sec / FRAME_SEC))
const frameEnd = (sec: number) => Math.max(0, Math.ceil(sec / FRAME_SEC))

// --- Text ---

export function normaliseWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/(^|\s)'+|'+(?=\s|$)/g, " ")
    .split(/\s+/)
    .filter(Boolean)
}

function scoreText(truth: readonly TruthLine[], predicted: readonly PredictedLine[]): SceneScore["text"] {
  const words = (lines: readonly { start: number; text: string }[]) =>
    [...lines].sort((a, b) => a.start - b.start).flatMap((l) => normaliseWords(l.text))
  const t = words(truth)
  const p = words(predicted)
  const { substitutions, insertions, deletions } = editOps(t, p)
  return {
    wer: round(ratio(substitutions + insertions + deletions, t.length), 3),
    truthWords: t.length,
    predictedWords: p.length,
    substitutions,
    insertions,
    deletions,
  }
}

/** Word-level edit distance from `ref` to `hyp`, split into its operations. */
export function editOps(ref: readonly string[], hyp: readonly string[]): { substitutions: number; insertions: number; deletions: number } {
  const n = ref.length
  const m = hyp.length
  // cost[i][j] with the ops that got there.
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  const op = Array.from({ length: n + 1 }, () => new Array<0 | 1 | 2 | 3>(m + 1).fill(0))
  for (let i = 1; i <= n; i++) {
    cost[i][0] = i
    op[i][0] = 3
  }
  for (let j = 1; j <= m; j++) {
    cost[0][j] = j
    op[0][j] = 2
  }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const same = ref[i - 1] === hyp[j - 1]
      const sub = cost[i - 1][j - 1] + (same ? 0 : 1)
      const ins = cost[i][j - 1] + 1
      const del = cost[i - 1][j] + 1
      if (sub <= ins && sub <= del) {
        cost[i][j] = sub
        op[i][j] = same ? 0 : 1
      } else if (ins <= del) {
        cost[i][j] = ins
        op[i][j] = 2
      } else {
        cost[i][j] = del
        op[i][j] = 3
      }
    }
  }
  let substitutions = 0
  let insertions = 0
  let deletions = 0
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const o = op[i][j]
    if (o === 0 || o === 1) {
      if (o === 1) substitutions++
      i--
      j--
    } else if (o === 2) {
      insertions++
      j--
    } else {
      deletions++
      i--
    }
  }
  return { substitutions, insertions, deletions }
}

// --- Helpers ---

function ratio(a: number, b: number): number {
  return b > 0 ? a / b : a === 0 ? 1 : 0
}

function f1(p: number, r: number): number {
  return p + r > 0 ? round((2 * p * r) / (p + r), 3) : 0
}

function round(x: number, digits: number): number {
  const k = 10 ** digits
  return Math.round(x * k) / k
}
