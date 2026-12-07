import { describe, expect, it } from "vitest"
import { SPEAKER_RULES, buildLines, mergeSameSpeaker, cleanWords, cleanWordsTraced, clusterSpeakers, clusterSpeakersTraced, joinWords, LINE_RULES, planWindows, type Word } from "./script-lines"

const w = (text: string, start: number, end: number): Word => ({ text, start, end })
const everywhere = [{ start: 0, end: 100 }]

describe("cleanWords", () => {
  it("drops words over silence, which Whisper sometimes invents", () => {
    const words = [w(" Hello", 1, 1.4), w(" there.", 1.5, 1.9), w(" Thanks", 20, 20.5)]
    const speech = [{ start: 0.9, end: 2 }]
    expect(cleanWords(words, speech, 30).map((x) => x.text)).toEqual([" Hello", " there."])
  })

  it("fixes swapped, zero-length and out-of-range times", () => {
    const out = cleanWords([w(" b", 3, 2), w(" a", 1, 1), w(" c", 9, 12)], everywhere, 10)
    expect(out).toEqual([w(" a", 1, 1.05), w(" b", 2, 3), w(" c", 9, 10)])
  })

  it("cuts a word stretched far past its sound", () => {
    expect(cleanWords([w(" so", 17.6, 28.2)], everywhere, 60)).toEqual([w(" so", 17.6, 19.6)])
  })

  it("drops empty pieces", () => {
    expect(cleanWords([w("  ", 1, 2)], everywhere, 10)).toEqual([])
  })
})

describe("buildLines", () => {
  it("splits at long pauses and joins word pieces", () => {
    const words = [w(" Where", 1, 1.3), w(" were", 1.35, 1.6), w(" you?", 1.65, 2), w(" Out.", 3.5, 3.9)]
    const lines = buildLines(words, everywhere, 10)
    expect(lines.map((l) => l.text)).toEqual(["Where were you?", "Out."])
    expect(lines[0].start).toBeCloseTo(1 - LINE_RULES.padStartSec)
  })

  it("splits after a full stop with a short pause, but not after a comma", () => {
    const words = [w(" Wait,", 1, 1.3), w(" stop.", 1.6, 2), w(" Now", 2.3, 2.6)]
    expect(buildLines(words, everywhere, 10).map((l) => l.text)).toEqual(["Wait, stop.", "Now"])
  })

  it("splits a very long run of words", () => {
    const words = Array.from({ length: 40 }, (_, i) => w(" la", i * 0.4, i * 0.4 + 0.35))
    const lines = buildLines(words, everywhere, 30)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(l.end - l.start).toBeLessThan(13)
  })

  it("stretches the end into the sound the last word sits in, a little", () => {
    const lines = buildLines([w(" Hi", 1, 1.2)], [{ start: 0.9, end: 1.6 }], 10)
    expect(lines[0].end).toBeCloseTo(1.6)
  })

  it("meets halfway when two lines' padding would overlap", () => {
    const words = [w(" One.", 1, 1.5), w(" Two", 1.8, 2.1)]
    const [a, b] = buildLines(words, everywhere, 10)
    expect(a.end).toBeLessThanOrEqual(b.start)
    expect(a.end).toBeGreaterThanOrEqual(1.5)
    expect(b.start).toBeLessThanOrEqual(1.8)
  })

  it("keeps lines inside the scene", () => {
    const [line] = buildLines([w(" End", 9.9, 10)], everywhere, 10)
    expect(line.end).toBe(10)
  })
})

describe("joinWords", () => {
  it("keeps Whisper's own spacing and trims it", () => {
    expect(joinWords([w(" I", 0, 1), w("'m", 1, 2), w(" here", 2, 3)])).toBe("I'm here")
  })
})

describe("clusterSpeakers", () => {
  const voice = (...v: number[]) => new Float32Array(v)
  it("groups lines by voice, numbered by first appearance", () => {
    const lines = [
      { embedding: voice(0, 1, 0.1), durationSec: 2 },
      { embedding: voice(1, 0, 0), durationSec: 2 },
      { embedding: voice(0.1, 1, 0), durationSec: 3 },
      { embedding: voice(0.9, 0.1, 0), durationSec: 2 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 1, 0, 1])
  })

  it("puts short lines with the closest speaker", () => {
    const lines = [
      { embedding: voice(1, 0), durationSec: 2 },
      { embedding: voice(0, 1), durationSec: 2 },
      { embedding: voice(0.2, 1), durationSec: 0.3 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 1, 1])
  })

  it("gives a line with no embedding its neighbour's speaker", () => {
    const lines = [
      { embedding: voice(1, 0), durationSec: 2 },
      { embedding: null, durationSec: 2 },
      { embedding: voice(0, 1), durationSec: 2 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 0, 1])
  })

  it("folds a speaker with hardly any speech into the most similar one", () => {
    const lines = [
      { embedding: voice(1, 0, 0), durationSec: 3 },
      { embedding: voice(0.9, 0.2, 0), durationSec: 2 },
      { embedding: voice(0, 0, 1), durationSec: 4 },
      // A short shout: its own voice print, but closer to the first speaker than the second.
      { embedding: voice(0.6, 0.8, 0), durationSec: 1.5 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 0, 1, 0])
  })

  it("keeps a short speaker apart when it's like nobody else", () => {
    const lines = [
      { embedding: voice(1, 0, 0), durationSec: 4 },
      { embedding: voice(0, 1, 0), durationSec: 1.5 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 1])
  })

  it("merges down to the number of speakers given", () => {
    const lines = [
      { embedding: voice(1, 0, 0), durationSec: 4 },
      { embedding: voice(0, 1, 0), durationSec: 4 },
      { embedding: voice(0, 0.2, 1), durationSec: 4 },
    ]
    expect(clusterSpeakers(lines)).toEqual([0, 1, 2])
    expect(clusterSpeakers(lines, 2)).toEqual([0, 1, 1])
  })

  it("lets a short scene keep two speakers", () => {
    // 4 s of speech in all: the 10 s minimum would fold the second voice in, the 15% share doesn't.
    const lines = [
      { embedding: voice(1, 0.1, 0), durationSec: 1.6 },
      { embedding: voice(0.1, 1, 0), durationSec: 1.6 },
      { embedding: voice(1, 0, 0.1), durationSec: 0.8 },
    ]
    expect(clusterSpeakers(lines, null, { ...SPEAKER_RULES, minReliableSec: 0.5 })).toEqual([0, 1, 0])
  })

  it("is one speaker when nothing has an embedding", () => {
    expect(clusterSpeakers([{ embedding: null, durationSec: 1 }, { embedding: null, durationSec: 1 }])).toEqual([0, 0])
  })
})

describe("planWindows", () => {
  it("packs speech into windows cut at silences, with padding", () => {
    const speech = [
      { start: 1, end: 5 },
      { start: 6, end: 20 },
      { start: 25, end: 40 },
    ]
    expect(planWindows(speech, 50, 28, 0.5)).toEqual([
      { start: 0.5, end: 20.5 },
      { start: 24.5, end: 40.5 },
    ])
  })

  it("keeps a long stretch of speech whole and inside the scene", () => {
    expect(planWindows([{ start: 0, end: 45 }], 45, 28, 0.3)).toEqual([{ start: 0, end: 45 }])
  })

  it("never overlaps windows", () => {
    const windows = planWindows([{ start: 1, end: 28 }, { start: 28.2, end: 30 }], 40, 28, 0.3)
    expect(windows[1].start).toBeGreaterThanOrEqual(windows[0].end)
  })
})

describe("traces for the debug view", () => {
  it("says why each word was dropped", () => {
    const { kept, dropped } = cleanWordsTraced([w(" hi", 1, 1.2), w("  ", 2, 3), w(" ghost", 20, 21)], [{ start: 0.9, end: 1.5 }], 30)
    expect(kept.map((x) => x.text)).toEqual([" hi"])
    expect(dropped.map((d) => d.reason)).toEqual(["empty", "no sound under it"])
  })

  it("says why each line starts", () => {
    const words = [w(" One.", 1, 1.5), w(" Two", 1.8, 2.1), w(" three", 3.5, 3.9)]
    expect(buildLines(words, everywhere, 10).map((l) => l.reason)).toEqual(["first words", "sentence end, pause 0.30 s", "pause 1.40 s"])
  })

  it("takes its thresholds as rules", () => {
    const words = [w(" a", 1, 1.2), w(" b", 1.7, 1.9)]
    expect(buildLines(words, everywhere, 10, { ...LINE_RULES, maxPauseSec: 0.7 })).toHaveLength(1)
    expect(buildLines(words, everywhere, 10, { ...LINE_RULES, maxPauseSec: 0.4 })).toHaveLength(2)
  })

  it("records the clustering's merges, its stop and the similarity matrix", () => {
    const v = (...x: number[]) => new Float32Array(x)
    const { speakers, trace } = clusterSpeakersTraced([
      { embedding: v(1, 0), durationSec: 4 },
      { embedding: v(0.9, 0.1), durationSec: 4 },
      { embedding: v(0, 1), durationSec: 4 },
    ])
    expect(speakers).toEqual([0, 0, 1])
    expect(trace.steps.map((s) => s.kind).slice(0, 2)).toEqual(["merge", "stop"])
    expect(trace.similarity[0][0]).toBeCloseTo(1)
    expect(trace.similarity[0][2]).toBeCloseTo(0)
  })
})

describe("mergeSameSpeaker", () => {
  const line = (start: number, end: number, speaker: number, text: string) => ({ start, end, speaker, text, reason: "x" })
  it("merges close neighbours by the same speaker, up to a length", () => {
    const rules = { ...LINE_RULES, mergeGapSec: 0.5, mergeMaxSec: 8 }
    const { lines, from } = mergeSameSpeaker([line(0, 2, 0, "a."), line(2.3, 4, 0, "b."), line(4.2, 5, 1, "c."), line(7, 8, 1, "d.")], rules)
    expect(lines.map((l) => [l.start, l.end, l.speaker, l.text])).toEqual([
      [0, 4, 0, "a. b."],
      [4.2, 5, 1, "c."],
      [7, 8, 1, "d."],
    ])
    expect(from).toEqual([[0, 1], [2], [3]])
  })

  it("does nothing when merging is off", () => {
    const { lines } = mergeSameSpeaker([line(0, 2, 0, "a"), line(2.1, 3, 0, "b")], { ...LINE_RULES, mergeGapSec: 0 })
    expect(lines).toHaveLength(2)
  })
})
