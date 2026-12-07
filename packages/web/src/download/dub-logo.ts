/**
 * The dubbltake.io wordmark, burned into a downloaded dub's picture
 * (bottom right), drawn like the app's Wordmark: "dubbl" in white, "take"
 * in butter, a small ".io" in mint, on a solid ink badge.
 *
 * The badge is fully opaque and lined up with the encoder's 16px blocks, so
 * the blocks under the mark are the same in every frame. The encoder then
 * keeps them sharp almost for free, however low the scene's bitrate; a
 * see-through mark over moving video would get as blurry as the video.
 */

/** Matches the design tokens (theme/tokens.css). Canvas can't read CSS custom properties off a detached canvas. */
const INK = "#14101f"
const WHITE = "#ffffff"
const BUTTER = "#ffd166"
const MINT = "#06d6a0"
const FONT_FAMILY = `"Lilita One", "Arial Black", system-ui, sans-serif`

/** The wordmark's font size as a share of the video's height, and the badge's margin from the edges. */
const SIZE_SHARE = 0.055
const MARGIN_SHARE = 0.035
const MIN_FONT_PX = 14
/** ".io" is half size, but never smaller than this, so it stays readable in small video. */
const MIN_SUFFIX_PX = 11
/** Space around the wordmark inside the badge, and its corner radius, as shares of the font size. */
const PAD_X_SHARE = 0.45
const PAD_Y_SHARE = 0.3
const RADIUS_SHARE = 0.35
/** H.264 codes pictures in 16x16 blocks; the badge's edges fall on them. */
const BLOCK = 16

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Waits for the display font, so the first frames don't fall back to another typeface. */
export async function loadLogoFont(): Promise<void> {
  try {
    await document.fonts.load(`400 32px ${FONT_FAMILY}`)
  } catch {
    // The fallback fonts still make a readable mark.
  }
}

/** The wordmark's font size for a video `videoHeight` pixels tall. */
export function logoFontPx(videoHeight: number): number {
  return Math.max(MIN_FONT_PX, Math.round(videoHeight * SIZE_SHARE))
}

/**
 * Where the badge goes in a `videoWidth` x `videoHeight` frame, for a
 * wordmark `markWidth` x `markHeight` at `fontPx`: bottom right, padded, with
 * every edge on a 16px block boundary (rounded outwards for its size,
 * inwards for its position), so no block mixes badge and video except at
 * the rounded corners.
 */
export function logoBadgeRect(videoWidth: number, videoHeight: number, markWidth: number, markHeight: number, fontPx: number): Rect {
  const width = Math.min(ceilTo(markWidth + 2 * fontPx * PAD_X_SHARE, BLOCK), floorTo(videoWidth, BLOCK))
  const height = Math.min(ceilTo(markHeight + 2 * fontPx * PAD_Y_SHARE, BLOCK), floorTo(videoHeight, BLOCK))
  const margin = Math.round(Math.min(videoWidth, videoHeight) * MARGIN_SHARE)
  const x = Math.max(0, floorTo(videoWidth - width - margin, BLOCK))
  const y = Math.max(0, floorTo(videoHeight - height - margin, BLOCK))
  return { x, y, width, height }
}

/**
 * The badge with the wordmark on it, for a video `videoWidth` x
 * `videoHeight`, and where it goes. Opaque except its rounded corners.
 */
export function renderLogo(videoWidth: number, videoHeight: number): { canvas: HTMLCanvasElement; at: Rect } {
  const fontPx = logoFontPx(videoHeight)
  const parts = [
    { text: "dubbl", color: WHITE, px: fontPx },
    { text: "take", color: BUTTER, px: fontPx },
    { text: ".io", color: MINT, px: Math.max(MIN_SUFFIX_PX, Math.round(fontPx / 2)) },
  ]

  const canvas = document.createElement("canvas")
  const measure = canvas.getContext("2d")
  if (!measure) throw new Error("Couldn't draw the logo.")
  let ascent = 0
  let descent = 0
  const widths = parts.map(({ text, px }) => {
    measure.font = `400 ${px}px ${FONT_FAMILY}`
    const m = measure.measureText(text)
    ascent = Math.max(ascent, m.actualBoundingBoxAscent || px * 0.8)
    descent = Math.max(descent, m.actualBoundingBoxDescent || 0)
    return m.width
  })
  const markWidth = widths.reduce((a, b) => a + b, 0)
  const markHeight = ascent + descent

  const at = logoBadgeRect(videoWidth, videoHeight, markWidth, markHeight, fontPx)
  canvas.width = at.width
  canvas.height = at.height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Couldn't draw the logo.")

  ctx.fillStyle = INK
  ctx.beginPath()
  ctx.roundRect(0, 0, at.width, at.height, Math.round(fontPx * RADIUS_SHARE))
  ctx.fill()

  ctx.textBaseline = "alphabetic"
  const baseline = Math.round((at.height + ascent - descent) / 2)
  let x = Math.round((at.width - markWidth) / 2)
  parts.forEach(({ text, color, px }, i) => {
    ctx.font = `400 ${px}px ${FONT_FAMILY}`
    ctx.fillStyle = color
    ctx.fillText(text, x, baseline)
    x += widths[i]
  })
  return { canvas, at }
}

/** The badge, drawn, and where it goes in the frame. */
export interface PlacedLogo {
  image: CanvasImageSource
  at: Rect
}

/**
 * Gets the badge for a video `width` x `height`. The page draws it (fonts
 * load reliably there); a render in a worker asks the page for it.
 */
export type LogoSource = (width: number, height: number) => Promise<PlacedLogo>

/** The badge drawn on this page, once the display font has loaded. */
export const pageLogo: LogoSource = async (width, height) => {
  await loadLogoFont()
  const { canvas, at } = renderLogo(width, height)
  return { image: canvas, at }
}

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/**
 * A frame painter for mediabunny's `process` hook: draws each decoded frame
 * onto one reused canvas with the badge on top, and returns that canvas
 * (mediabunny copies it into a new frame straight away). An OffscreenCanvas
 * where there is one, so it works in a worker.
 */
export function logoPainter(width: number, height: number, logo: PlacedLogo): (frame: { draw: (ctx: Context2D, dx: number, dy: number, dw: number, dh: number) => void }) => OffscreenCanvas | HTMLCanvasElement {
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height })
  const ctx = canvas.getContext("2d", { alpha: false }) as Context2D | null
  if (!ctx) throw new Error("Couldn't draw the video.")
  return (frame) => {
    frame.draw(ctx, 0, 0, width, height)
    ctx.drawImage(logo.image, logo.at.x, logo.at.y)
    return canvas
  }
}

function ceilTo(n: number, step: number): number {
  return Math.ceil(n / step) * step
}

function floorTo(n: number, step: number): number {
  return Math.floor(n / step) * step
}
