/**
 * The sounds of mic setup's sync step (sync-measure.ts plays them): bell-like
 * chimes for the speaker sync, and a marimba beat for the headphones
 * clap-along. Each note rises in 1 ms and then rings away, so it's kind on
 * the ears and its start is still sharp. The chimes are also given to the
 * matched filter (matched-filter.ts) as the exact shapes to look for.
 * Kept free of Web Audio so it can be tested.
 */

import type { MatchTemplate } from "./matched-filter"

interface Voice {
  /** Overtones, as multiples of the note's pitch and their loudness against it. */
  partials: readonly { ratio: number; gain: number }[]
  level: number
  /** How fast it dies away: the time to fall to about a third, in seconds. */
  decaySec: number
  attackSec: number
  lengthSec: number
}

/** A glassy chime for the speaker sync: a bright note and a fifth above, short enough to keep out of the next one's way. */
const CHIME: Voice = {
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 1.5, gain: 0.35 },
    { ratio: 3, gain: 0.12 },
  ],
  level: 0.6,
  decaySec: 0.03,
  attackSec: 0.001,
  lengthSec: 0.16,
}

/** A soft marimba note for the clap-along beat. */
const MARIMBA: Voice = {
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 3.9, gain: 0.18 },
    { ratio: 9.2, gain: 0.04 },
  ],
  level: 0.45,
  decaySec: 0.07,
  attackSec: 0.002,
  lengthSec: 0.35,
}

/** Note pitches, in Hz. */
const C5 = 523.25
const G5 = 783.99
const C6 = 1046.5
const D6 = 1174.66
const E6 = 1318.51
const G6 = 1567.98
const A6 = 1760

/** The speaker sync's chimes rise through a pentatonic scale, so the five sound like a little tune, not a test. */
const CHIME_SCALE = [C6, D6, E6, G6, A6]

/**
 * How much of each chime the matched filter compares: its start and the
 * loud part of its ring. Later, the room's echoes blur it more than they help.
 */
const TEMPLATE_SEC = 0.04

/**
 * One note, `lengthSec` long. `phase` shifts every partial: a quarter turn
 * gives the note's quadrature twin, which the matched filter pairs with it.
 */
function renderNote(rate: number, freq: number, voice: Voice, lengthSec = voice.lengthSec, phase = 0): Float32Array {
  const out = new Float32Array(Math.round(lengthSec * rate))
  const total = voice.partials.reduce((sum, p) => sum + p.gain, 0)
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    const envelope = Math.min(1, t / voice.attackSec) * Math.exp(-t / voice.decaySec)
    let wave = 0
    for (const p of voice.partials) wave += p.gain * Math.sin(2 * Math.PI * freq * p.ratio * t + phase)
    out[i] = (voice.level * envelope * wave) / total
  }
  return out
}

/** Adds `note` into `samples` from `time` seconds. */
function mixIn(samples: Float32Array, rate: number, time: number, note: Float32Array): void {
  const from = Math.round(time * rate)
  for (let i = 0; i < note.length && from + i < samples.length; i++) samples[from + i] += note[i]
}

function chimePitch(n: number): number {
  return CHIME_SCALE[n % CHIME_SCALE.length]
}

/** Writes a chime at each time given, in seconds, rising in pitch. */
export function writeChimes(samples: Float32Array, rate: number, at: readonly number[]): void {
  at.forEach((time, n) => mixIn(samples, rate, time, renderNote(rate, chimePitch(n), CHIME)))
}

/** What the matched filter looks for: the start of each chime writeChimes writes, in order. */
export function chimeTemplates(rate: number, count: number): MatchTemplate[] {
  return Array.from({ length: count }, (_, n) => ({
    inPhase: renderNote(rate, chimePitch(n), CHIME, TEMPLATE_SEC),
    quadrature: renderNote(rate, chimePitch(n), CHIME, TEMPLATE_SEC, Math.PI / 2),
  }))
}

/**
 * Writes the clap-along beat into `samples` at each time given, in seconds:
 * the first `countIn` a rising count-in (low C, up to G), then a steady,
 * brighter C to clap on.
 */
export function writeBeats(samples: Float32Array, rate: number, at: readonly number[], countIn: number): void {
  at.forEach((time, n) => {
    const freq = n < countIn ? (n < countIn - 1 ? C5 : G5) : C6
    mixIn(samples, rate, time, renderNote(rate, freq, MARIMBA))
  })
}
