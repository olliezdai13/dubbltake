/**
 * Finding a known sound in a recording by its shape, not its loudness: a
 * matched filter. Each expected sound's template is slid along the
 * recording around where it should be, and the place it lines up best is
 * where the sound arrived. Used by the speaker sync (sync-measure.ts) to
 * time the chimes (sync-sounds.ts) heard back through the mic.
 *
 * Why not a loudness threshold (click-echo.ts): a match depends on the
 * sound's pitch and shape, so a quiet chime still lines up clearly, and
 * talking, a fan or a cough, which don't look like the chime, barely
 * register. Why a pair of templates: a pitched note lines up almost as well
 * one wave-cycle early or late, so matching the note alone could land a
 * cycle off. Matching it and its quadrature twin (every partial a quarter
 * turn on) and combining the two gives the match's envelope, which has one
 * clear peak where the note starts. Kept free of Web Audio so it can be
 * tested.
 */

import { median, type EchoWindow } from "./click-echo"
import { fft, nextPowerOfTwo } from "./fft"

/** A sound to look for, as the same note twice, a quarter turn apart. */
export interface MatchTemplate {
  inPhase: Float32Array
  quadrature: Float32Array
}

/**
 * How far the best match has to stand above the typical match in its
 * window to count: noise alone peaks at about 3 times its median.
 */
export const MIN_CLARITY = 6

/**
 * The match's envelope at each start position from `from` to `to`
 * (exclusive), in samples: how well the template lines up there, whatever
 * the phase. The template and its quadrature twin are one complex template,
 * and the correlation is done through the FFT.
 */
export function matchEnvelope(recording: Float32Array, template: MatchTemplate, from: number, to: number): Float32Array {
  const { inPhase, quadrature } = template
  const positions = Math.max(0, to - from)
  const span = positions + inPhase.length - 1
  const size = nextPowerOfTwo(span)
  // The recording's stretch: every sample the template touches at any position.
  const segRe = new Float64Array(size)
  const segIm = new Float64Array(size)
  for (let n = 0; n < span; n++) segRe[n] = recording[from + n] ?? 0
  // The template, conjugated: inPhase - i * quadrature.
  const tplRe = new Float64Array(size)
  const tplIm = new Float64Array(size)
  for (let n = 0; n < inPhase.length; n++) {
    tplRe[n] = inPhase[n]
    tplIm[n] = -quadrature[n]
  }
  fft(segRe, segIm)
  fft(tplRe, tplIm)
  // conj(template spectrum) times the recording's: the correlation sum_n (inPhase + i * quadrature)[n] * recording[k + n].
  for (let k = 0; k < size; k++) {
    const re = tplRe[k] * segRe[k] + tplIm[k] * segIm[k]
    const im = tplRe[k] * segIm[k] - tplIm[k] * segRe[k]
    segRe[k] = re
    segIm[k] = im
  }
  fft(segRe, segIm, true)
  const out = new Float32Array(positions)
  for (let k = 0; k < positions; k++) out[k] = Math.hypot(segRe[k], segIm[k])
  return out
}

/**
 * How late each expected sound arrived in a recording, in seconds
 * (negative if early), or null where it can't be clearly found.
 * `recordingStart` is the time of the recording's first sample, and
 * `expected` the times each sound should arrive, on the same clock; the
 * sounds' templates come in the same order. Search windows must not
 * overlap. Timing is to a fraction of a sample.
 */
export function matchOffsets(
  recording: Float32Array,
  rate: number,
  recordingStart: number,
  expected: readonly number[],
  templates: readonly MatchTemplate[],
  search: EchoWindow,
): (number | null)[] {
  return expected.map((time, n) => {
    const template = templates[n]
    const center = (time - recordingStart) * rate
    const from = Math.max(0, Math.round(center - search.beforeSec * rate))
    const to = Math.min(recording.length - template.inPhase.length + 1, Math.round(center + search.afterSec * rate))
    if (to - from < 3) return null
    const envelope = matchEnvelope(recording, template, from, to)
    let best = 0
    for (let k = 1; k < envelope.length; k++) if (envelope[k] > envelope[best]) best = k
    const typical = median(Array.from(envelope)) ?? 0
    if (envelope[best] === 0 || envelope[best] < MIN_CLARITY * typical) return null
    // At the window's edge, the true best may lie outside it.
    if (best === 0 || best === envelope.length - 1) return null
    return (from + best + peakShift(envelope[best - 1], envelope[best], envelope[best + 1]) - center) / rate
  })
}

/** Where the top of a parabola through three neighbouring values lies, relative to the middle one (-0.5 to 0.5). */
function peakShift(before: number, at: number, after: number): number {
  const curve = before - 2 * at + after
  return curve === 0 ? 0 : (0.5 * (before - after)) / curve
}
