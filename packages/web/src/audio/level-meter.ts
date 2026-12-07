/**
 * The mic level meter in the settings cog (room/LevelMeter.tsx): a dB scale
 * with a normal speaking voice (mic-check.ts's target, after the voice
 * level) at the middle, so a player can see at a glance whether they're
 * speaking up. It rises at once and falls back smoothly, like a VU meter,
 * so it follows the voice instead of flickering.
 */

import { TARGET_SPEECH_DB } from "./mic-check"
import { clampVoiceLevel } from "./voice-level"

/** The meter's empty end, in dBFS: as far below the target as the target is below full scale. */
const FLOOR_DB = 2 * TARGET_SPEECH_DB
/** How fast the meter falls, in meter widths per second. */
const FALL_PER_SEC = 1.5

/** Where a level in dBFS sits on the meter, 0..1, with the target at 0.5. */
export function meterPosition(db: number): number {
  if (!Number.isFinite(db)) return 0
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB))
}

/** The meter's next position: straight up to a louder level, falling back toward a quieter one. */
export function nextMeter(previous: number, target: number, dtSec: number): number {
  return target >= previous ? target : Math.max(target, previous - FALL_PER_SEC * dtSec)
}

/**
 * Runs `onValue` every frame with the meter's position for `analyser`'s
 * input, scaled by `level()` (1 for audio the level is already applied
 * to). Returns the stopper, which also sends a last 0.
 */
export function runLevelMeter(analyser: AnalyserNode, level: () => number, onValue: (position: number) => void): () => void {
  const samples = new Float32Array(analyser.fftSize)
  let position = 0
  let last = performance.now()
  let frame = 0
  const tick = (now: number) => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const x of samples) sum += x * x
    const rms = Math.sqrt(sum / samples.length) * clampVoiceLevel(level())
    const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity
    position = nextMeter(position, meterPosition(db), Math.max(0, (now - last) / 1000))
    last = now
    onValue(position)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    onValue(0)
  }
}
