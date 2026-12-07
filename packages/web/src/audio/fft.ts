/**
 * A plain radix-2 fast Fourier transform, for the matched filter
 * (matched-filter.ts): sliding a template along a recording is a
 * correlation, and done through the FFT it takes milliseconds instead of a
 * second on a phone. Complex values are kept as separate real and
 * imaginary arrays, transformed in place. Kept free of Web Audio so it can
 * be tested.
 */

/** The smallest power of two at least `n`. */
export function nextPowerOfTwo(n: number): number {
  let size = 1
  while (size < n) size *= 2
  return size
}

/**
 * Transforms (re, im) in place: forward, or inverse (scaled by 1/n, so a
 * forward then an inverse gives back the input). The length must be a power
 * of two.
 */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  if (n !== im.length || (n & (n - 1)) !== 0) throw new Error("fft: the length must be a power of two")

  // Reorder into bit-reversed positions.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }

  // Combine ever larger halves.
  const sign = inverse ? 1 : -1
  for (let size = 2; size <= n; size *= 2) {
    const step = (sign * 2 * Math.PI) / size
    const stepRe = Math.cos(step)
    const stepIm = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let wRe = 1
      let wIm = 0
      for (let k = 0; k < size / 2; k++) {
        const a = start + k
        const b = a + size / 2
        const tRe = re[b] * wRe - im[b] * wIm
        const tIm = re[b] * wIm + im[b] * wRe
        re[b] = re[a] - tRe
        im[b] = im[a] - tIm
        re[a] += tRe
        im[a] += tIm
        const nextRe = wRe * stepRe - wIm * stepIm
        wIm = wRe * stepIm + wIm * stepRe
        wRe = nextRe
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n
      im[i] /= n
    }
  }
}
