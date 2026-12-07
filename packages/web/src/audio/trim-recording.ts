/**
 * Recorded mic audio arrives as chunks stamped with the AudioContext frame
 * of their first sample (see mic-recorder-worklet.js). Trimming to a frame
 * range on that same clock is what lines a dub up with the scene.
 */

export interface RecordedChunk {
  /** AudioContext frame of samples[0]. */
  startFrame: number
  samples: Float32Array
}

/**
 * Copies frames [fromFrame, fromFrame + frameCount) out of the chunks.
 * Frames no chunk covers (capture started late, or a dropout) stay silent.
 */
export function trimRecording(chunks: readonly RecordedChunk[], fromFrame: number, frameCount: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(0, frameCount))
  const toFrame = fromFrame + out.length
  for (const { startFrame, samples } of chunks) {
    const a = Math.max(fromFrame, startFrame)
    const b = Math.min(toFrame, startFrame + samples.length)
    if (a < b) out.set(samples.subarray(a - startFrame, b - startFrame), a - fromFrame)
  }
  return out
}

/**
 * Linear fade in over the first `fadeFrames` and out over the last, in place,
 * so a take cut out of a continuous recording doesn't click at its edges.
 */
export function applyEdgeFades(samples: Float32Array, fadeFrames: number): void {
  const n = Math.min(Math.max(0, Math.floor(fadeFrames)), Math.floor(samples.length / 2))
  for (let i = 0; i < n; i++) {
    const gain = i / n
    samples[i] *= gain
    samples[samples.length - 1 - i] *= gain
  }
}
