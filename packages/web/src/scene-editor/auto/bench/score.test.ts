import { describe, expect, it } from "vitest"
import { bestAssignment, editOps, iou, normaliseWords, scoreBoundaries, scoreScene, type PredictedLine, type TruthLine } from "./score"

const truth: TruthLine[] = [
  { start: 1, end: 3, speaker: "a", text: "Hello there." },
  { start: 3.2, end: 5, speaker: "b", text: "Hi, how are you?" },
  { start: 6, end: 8, speaker: "a", text: "Fine." },
]

describe("scoreScene", () => {
  it("gives a perfect prediction full marks", () => {
    const predicted: PredictedLine[] = truth.map((t) => ({ start: t.start, end: t.end, speaker: t.speaker === "a" ? 0 : 1, text: t.text }))
    const s = scoreScene(truth, predicted, 10)
    expect(s.score).toBe(100)
    expect(s.speakers.der).toBe(0)
    expect(s.text.wer).toBe(0)
    expect(s.lines.f1).toBe(1)
    expect(s.speakers.mapping).toEqual({ "0": "a", "1": "b" })
  })

  it("maps speakers whatever their numbers, and counts confusion", () => {
    const predicted: PredictedLine[] = [
      { start: 1, end: 3, speaker: 5, text: "hello there" },
      { start: 3.2, end: 5, speaker: 5, text: "hi how are you" },
      { start: 6, end: 8, speaker: 5, text: "fine" },
    ]
    const s = scoreScene(truth, predicted, 10)
    expect(s.speakers.mapping).toEqual({ "5": "a" })
    // b's 1.8 s is confused, out of 5.8 s of truth speech.
    expect(s.speakers.confusionSec).toBeCloseTo(1.8, 1)
    expect(s.speakers.der).toBeCloseTo(1.8 / 5.8, 2)
    expect(s.score).toBeLessThan(100)
  })

  it("counts a line that lumps two truth lines as one match and one miss", () => {
    const predicted: PredictedLine[] = [
      { start: 1, end: 5, speaker: 0, text: "hello there hi how are you" },
      { start: 6, end: 8, speaker: 0, text: "fine" },
    ]
    const s = scoreScene(truth, predicted, 10)
    expect(s.lines.recall).toBeCloseTo(2 / 3)
    expect(s.lines.precision).toBe(1)
    expect(s.text.wer).toBe(0)
  })

  it("scores nothing predicted as all missed", () => {
    const s = scoreScene(truth, [], 10)
    expect(s.speakers.missedSec).toBeCloseTo(5.8, 1)
    expect(s.lines.f1).toBe(0)
    expect(s.text.wer).toBe(1)
  })
})

describe("pieces", () => {
  it("matches boundaries within the tolerance, one-to-one", () => {
    const b = scoreBoundaries([{ start: 1, end: 2 }], [{ start: 1.2, end: 3 }])
    expect(b.precision).toBe(0.5)
    expect(b.recall).toBe(0.5)
    expect(b.meanOffsetSec).toBeCloseTo(0.2)
  })

  it("computes IoU", () => {
    expect(iou({ start: 0, end: 2 }, { start: 1, end: 3 })).toBeCloseTo(1 / 3)
    expect(iou({ start: 0, end: 1 }, { start: 2, end: 3 })).toBe(0)
  })

  it("finds the best one-to-one assignment", () => {
    expect(bestAssignment([[5, 4], [4, 0]])).toEqual([1, 0])
    expect(bestAssignment([[1], [3], [2]])).toEqual([-1, 0, -1])
  })

  it("normalises words for WER", () => {
    expect(normaliseWords("Don't STOP, 'now'!")).toEqual(["don't", "stop", "now"])
  })

  it("splits edits into substitutions, insertions and deletions", () => {
    expect(editOps(["a", "b", "c"], ["a", "x", "c", "d"])).toEqual({ substitutions: 1, insertions: 1, deletions: 0 })
    expect(editOps(["a", "b"], [])).toEqual({ substitutions: 0, insertions: 0, deletions: 2 })
  })
})
