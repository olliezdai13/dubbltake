/**
 * Draws a stretch of an audio buffer as a waveform on a canvas: one peak per
 * device pixel. Shared by the whole-scene timeline and the zoomed view in
 * the line editor, and scaled to the loudest moment of the whole buffer, so
 * the two look alike and a quiet stretch looks quiet when zoomed in.
 */

const loudest = new WeakMap<AudioBuffer, number>()

function peakOf(buffer: AudioBuffer): number {
  let max = loudest.get(buffer)
  if (max === undefined) {
    max = 0
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = buffer.getChannelData(c)
      for (let i = 0; i < data.length; i += 4) max = Math.max(max, Math.abs(data[i]))
    }
    loudest.set(buffer, max)
  }
  return max
}

/**
 * Draws `buffer` from `fromMs` to `toMs` across a canvas `cssWidth` by
 * `cssHeight` CSS pixels, in the canvas's CSS `color`.
 */
export function drawWaveform(
  canvas: HTMLCanvasElement,
  buffer: AudioBuffer,
  fromMs: number,
  toMs: number,
  cssWidth: number,
  cssHeight: number,
): void {
  const ratio = globalThis.devicePixelRatio || 1
  const w = Math.max(1, Math.round(cssWidth * ratio))
  const h = Math.max(1, Math.round(cssHeight * ratio))
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext("2d")
  if (!g) return
  g.clearRect(0, 0, w, h)
  const max = peakOf(buffer)
  if (max <= 0 || toMs <= fromMs) return

  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  const first = (fromMs / 1000) * buffer.sampleRate
  const perPx = (((toMs - fromMs) / 1000) * buffer.sampleRate) / w
  // Long stretches skip samples; short ones (zoomed in) read them all.
  const stride = perPx > 64 ? 4 : 1
  g.fillStyle = getComputedStyle(canvas).color
  const mid = h / 2
  for (let x = 0; x < w; x++) {
    const from = Math.floor(first + x * perPx)
    const to = Math.min(buffer.length, Math.max(from + 1, Math.floor(first + (x + 1) * perPx)))
    let peak = 0
    for (let i = Math.max(0, from); i < to; i += stride) {
      for (const ch of channels) peak = Math.max(peak, Math.abs(ch[i]))
    }
    const half = Math.max(ratio / 2, (peak / max) * (mid - ratio))
    g.fillRect(x, mid - half, 1, half * 2)
  }
}
