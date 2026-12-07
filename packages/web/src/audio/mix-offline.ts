/**
 * Mixes audio layers into one AudioBuffer, faster than real time, with an
 * OfflineAudioContext. Layers are placed by the same rule as ScenePlayer
 * (layerSpan), so the mix is exactly what a live playback of the same
 * layers sends to the speakers, without the timing wobble of recording it
 * as it plays.
 */

import { layerSpan } from "./layer-span"
import type { AudioLayer } from "./scene-player"

/**
 * Renders `layers` over the whole of `ctx`'s length, from scene time 0.
 * The layers' buffers can be decoded on any context; decoding them on
 * `ctx` saves resampling.
 */
export function mixOffline(ctx: OfflineAudioContext, layers: readonly AudioLayer[]): Promise<AudioBuffer> {
  const durationSec = ctx.length / ctx.sampleRate
  for (const layer of layers) {
    const span = layerSpan(layer, 0, durationSec)
    if (!span) continue
    const source = ctx.createBufferSource()
    source.buffer = layer.buffer
    source.connect(ctx.destination)
    source.start(span.from, span.offset, span.duration)
  }
  return ctx.startRendering()
}
