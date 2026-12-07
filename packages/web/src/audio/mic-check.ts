/**
 * The maths of the mic setup wizard's mic and volume steps (mic-setup/):
 * is the mic delivering any sound at all, and how loud is a normal speaking
 * voice through it, so the voice level (voice-level.ts) can bring it to the
 * same loudness as everyone else's. Kept free of Web Audio so it can be
 * tested.
 *
 * Takes are recorded raw (no browser auto volume), so a whisper stays a
 * whisper: the level is set once, here, from a normal voice, and the
 * dynamics of every take after are kept.
 */

import { clampVoiceLevel } from "./voice-level"

/**
 * Below this, the mic is sending silence: muted, unplugged, or the wrong
 * input chosen. Any working mic hears its own hiss above it.
 */
export const SILENT_DB = -90
/** The loudness a normal speaking voice is brought to, in dBFS of its speech. */
export const TARGET_SPEECH_DB = -20
/** Speech is what's this far above the room's quiet. */
const SPEECH_ABOVE_NOISE_DB = 12
/** And never quieter than this, however quiet the room. */
const SPEECH_MIN_DB = -60
/** "1, 2, 3" is well over this much speech. */
const MIN_SPEECH_SEC = 0.4
/** Levels are measured over windows this long. */
const WINDOW_SEC = 0.03
/** A raw peak this close to full scale means the mic itself is clipping. */
const CLIPPING_PEAK = 0.98

export function toDb(amplitude: number): number {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity
}

export function rmsDb(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  return samples.length ? toDb(Math.sqrt(sum / samples.length)) : -Infinity
}

/** Whether the mic is delivering any sound at all. */
export function micHeard(samples: Float32Array): boolean {
  return rmsDb(samples) > SILENT_DB
}

/** The RMS of each window, in dB. */
function windowDbs(samples: Float32Array, rate: number): number[] {
  const size = Math.max(1, Math.round(WINDOW_SEC * rate))
  const out: number[] = []
  for (let from = 0; from + size <= samples.length; from += size) out.push(rmsDb(samples.subarray(from, from + size)))
  return out
}

/** The room's quiet: the level of the quieter windows. */
export function noiseFloorDb(samples: Float32Array, rate: number): number {
  const dbs = windowDbs(samples, rate).sort((a, b) => a - b)
  return dbs.length ? dbs[Math.floor(dbs.length * 0.2)] : -Infinity
}

export type VoiceCheck =
  | { kind: "no-speech" }
  | {
      kind: "ok"
      /** The speech's loudness as recorded, in dBFS. */
      speechDb: number
      /** The voice level that brings it to the target. */
      level: number
      /** The level needed was past the most the slider gives: the mic is very quiet. */
      tooQuiet: boolean
      /** The mic itself clipped. */
      clipping: boolean
    }

/**
 * How loud the speech in `samples` is, and the voice level for it.
 * `noiseDb` is the room's quiet, measured before the player spoke.
 */
export function checkVoice(samples: Float32Array, rate: number, noiseDb: number): VoiceCheck {
  const threshold = Math.max(SPEECH_MIN_DB, noiseDb + SPEECH_ABOVE_NOISE_DB)
  const speech = windowDbs(samples, rate).filter((db) => db > threshold)
  if (speech.length * WINDOW_SEC < MIN_SPEECH_SEC) return { kind: "no-speech" }
  // The speech's average power, not its average dB, so loud syllables count for what they are.
  const power = speech.reduce((sum, db) => sum + 10 ** (db / 10), 0) / speech.length
  const speechDb = 10 * Math.log10(power)
  const wanted = 10 ** ((TARGET_SPEECH_DB - speechDb) / 20)
  const level = clampVoiceLevel(wanted)
  let peak = 0
  for (const s of samples) peak = Math.max(peak, Math.abs(s))
  return { kind: "ok", speechDb, level, tooQuiet: wanted > level * 1.1, clipping: peak >= CLIPPING_PEAK }
}
