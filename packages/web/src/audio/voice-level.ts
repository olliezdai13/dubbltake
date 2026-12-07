/**
 * Your voice level (set by the mic calibration in the settings cog): how loud your takes
 * are, so a quiet mic or a soft speaker sits level with everyone else. It's
 * applied to each take on your own device before it's encoded, so everyone
 * hears it, downloaded dubs keep it, and nothing extra goes over the
 * network. Takes already recorded keep the level they were made with.
 *
 * Turning a voice up can push its peaks past full scale, so above a knee
 * the level eases off smoothly instead of clipping (softLimit).
 */

export const VOICE_LEVEL_MIN = 0.5
export const VOICE_LEVEL_MAX = 4
export const VOICE_LEVEL_DEFAULT = 1

/** Below this, samples pass through untouched; above it they bend toward full scale. */
const KNEE = 0.8

const STORAGE_KEY = "dt-voice-level"

export function clampVoiceLevel(level: number): number {
  if (!Number.isFinite(level)) return VOICE_LEVEL_DEFAULT
  return Math.min(VOICE_LEVEL_MAX, Math.max(VOICE_LEVEL_MIN, level))
}

/** The level set during this visit, so it holds even where storage is blocked. */
let current: number | null = null
const listeners = new Set<(level: number) => void>()

/** This device's voice level, or 1 if it was never set. Saved in this browser, never sent anywhere. */
export function loadVoiceLevel(): number {
  if (current !== null) return current
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === null ? VOICE_LEVEL_DEFAULT : clampVoiceLevel(Number(saved))
  } catch {
    return VOICE_LEVEL_DEFAULT
  }
}

export function saveVoiceLevel(level: number): void {
  current = clampVoiceLevel(level)
  try {
    localStorage.setItem(STORAGE_KEY, String(current))
  } catch {
    // Storage blocked: the level lasts until the page closes.
  }
  for (const listener of listeners) listener(current)
}

/** Calls `listener` with each new level saved, until the returned function is called. */
export function onVoiceLevelChange(listener: (level: number) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** One sample through the limiter: unchanged below the knee, never past full scale. */
export function softLimit(x: number): number {
  const a = Math.abs(x)
  if (a <= KNEE) return x
  const room = 1 - KNEE
  return Math.sign(x) * (KNEE + room * Math.tanh((a - KNEE) / room))
}

/** Scales a take by the voice level, in place, through the limiter. Level 1 leaves it as it is. */
export function applyVoiceLevel(samples: Float32Array, level: number): void {
  const gain = clampVoiceLevel(level)
  if (gain === 1) return
  for (let i = 0; i < samples.length; i++) samples[i] = softLimit(samples[i] * gain)
}

/**
 * The voice level as a WaveShaper curve over inputs -1..1, so a live preview
 * sounds the same as applyVoiceLevel on a take. The gain is in the curve
 * (not a gain node before it) because a WaveShaper holds inputs past full
 * scale at its ends.
 */
export function voiceLevelCurve(level: number, points = 2049): Float32Array<ArrayBuffer> {
  const gain = clampVoiceLevel(level)
  const curve = new Float32Array(points)
  for (let i = 0; i < points; i++) curve[i] = softLimit(((i / (points - 1)) * 2 - 1) * gain)
  return curve
}
