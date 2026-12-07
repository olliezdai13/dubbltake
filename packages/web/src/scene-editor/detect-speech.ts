/**
 * Finds spoken lines in a voice-only stem, to suggest clip boundaries in the
 * scene editor. Plain loudness gating: a stem from a vocal separator is
 * near-silent between lines, so no speech model is needed for a first pass.
 *
 * Pure function over raw samples, so it runs anywhere (main thread, worker,
 * tests).
 */

export interface TimeRange {
  start: number
  end: number
}

export interface SpeechDetectionOptions {
  /** Loudness is measured over windows of this length. */
  windowSec: number
  /** A window counts as speech when within this many dB of the loudest window. */
  thresholdDb: number
  /** Gaps shorter than this are treated as pauses inside one line. */
  minSilenceSec: number
  /** Speech shorter than this (breaths, separator artefacts) is dropped. */
  minSpeechSec: number
  /** Added before and after each line so word edges aren't clipped. */
  paddingSec: number
}

export const DEFAULT_SPEECH_DETECTION: SpeechDetectionOptions = {
  windowSec: 0.02,
  thresholdDb: -30,
  minSilenceSec: 0.6,
  minSpeechSec: 0.3,
  paddingSec: 0.15,
}

export function detectSpeech(
  samples: Float32Array,
  sampleRate: number,
  options: Partial<SpeechDetectionOptions> = {},
): TimeRange[] {
  const opts = { ...DEFAULT_SPEECH_DETECTION, ...options }
  const windowSize = Math.max(1, Math.round(opts.windowSec * sampleRate))
  const windowCount = Math.ceil(samples.length / windowSize)
  if (windowCount === 0) return []

  const rms = new Float32Array(windowCount)
  let peak = 0
  for (let w = 0; w < windowCount; w++) {
    const from = w * windowSize
    const to = Math.min(from + windowSize, samples.length)
    let sum = 0
    for (let i = from; i < to; i++) sum += samples[i] * samples[i]
    rms[w] = Math.sqrt(sum / (to - from))
    peak = Math.max(peak, rms[w])
  }
  if (peak === 0) return []

  const threshold = peak * 10 ** (opts.thresholdDb / 20)
  const windowSec = windowSize / sampleRate
  const duration = samples.length / sampleRate

  // Runs of loud windows.
  const runs: TimeRange[] = []
  for (let w = 0; w < windowCount; w++) {
    if (rms[w] < threshold) continue
    const start = w * windowSec
    const end = Math.min((w + 1) * windowSec, duration)
    const last = runs.at(-1)
    if (last && start - last.end < opts.minSilenceSec) last.end = end
    else runs.push({ start, end })
  }

  // Drop blips, pad, then merge any lines the padding made overlap.
  const lines: TimeRange[] = []
  for (const run of runs) {
    if (run.end - run.start < opts.minSpeechSec) continue
    const padded = { start: Math.max(0, run.start - opts.paddingSec), end: Math.min(duration, run.end + opts.paddingSec) }
    const last = lines.at(-1)
    if (last && padded.start <= last.end) last.end = padded.end
    else lines.push(padded)
  }
  return lines
}

/** Averages channels into one, for analysis. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const length = Math.min(...channels.map((c) => c.length))
  const mono = new Float32Array(length)
  for (const channel of channels) {
    for (let i = 0; i < length; i++) mono[i] += channel[i] / channels.length
  }
  return mono
}
