/**
 * Which part of an audio layer sounds within a range of scene time. One
 * rule for every player of layers, live (ScenePlayer) or rendered to a
 * file (mix-offline.ts), so a download sounds exactly like the reveal.
 */

/** The parts of an AudioLayer (scene-player.ts) that decide when it sounds. */
export interface TimedLayer {
  buffer: { duration: number }
  sceneOffset: number
  from?: number
  to?: number
}

export interface LayerSpan {
  /** Scene time at which this layer starts sounding. */
  from: number
  /** Where in the buffer that is, in seconds. */
  offset: number
  /** How long it sounds for, in seconds. Always above 0. */
  duration: number
}

/**
 * The part of `layer` heard between scene times `start` and `end`: never
 * before its own start or `from`, never past its buffer's end or `to`.
 * Null if none of it is.
 */
export function layerSpan(layer: TimedLayer, start: number, end: number): LayerSpan | null {
  const from = Math.max(start, layer.from ?? layer.sceneOffset, layer.sceneOffset)
  const to = Math.min(end, layer.to ?? Infinity, layer.sceneOffset + layer.buffer.duration)
  if (to <= from) return null
  return { from, offset: from - layer.sceneOffset, duration: to - from }
}
