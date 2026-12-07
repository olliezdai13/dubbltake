/**
 * How big a script line is drawn on the dubbing desk. The script box has a
 * fixed height, so the controls under it never move between lines: a long
 * line shrinks instead of growing the box, until the whole line fits. It's
 * never cut off or ellipsed.
 *
 * Sizes are measured, not guessed from the character count, since how much
 * fits depends on the words, the font and the window's width. The desk
 * renders the line at a size, asks whether it fits, and keeps the biggest
 * size that does (`fitFontSize`).
 */

/** The size a short line is drawn at, in px. */
export const SCRIPT_MAX_PX = 30

/**
 * The floor, in px, only for absurdly long lines (a paragraph pasted into one
 * clip). Real lines fit well above it. At the floor the box scrolls rather
 * than cutting the line off.
 */
export const SCRIPT_MIN_PX = 9

/**
 * On a phone the script box is narrow but can grow taller, and text below
 * this is hard to read at arm's length, so a long line scrolls sooner.
 */
export const SCRIPT_MIN_PX_NARROW = 16

/** Boxes narrower than this, in px, are a phone's (desktop stages are wider). */
export const SCRIPT_NARROW_BOX_PX = 480

/** The floor for a script box of this width. */
export function scriptMinPx(boxWidth: number): number {
  return boxWidth < SCRIPT_NARROW_BOX_PX ? SCRIPT_MIN_PX_NARROW : SCRIPT_MIN_PX
}

/**
 * The biggest whole-pixel size from `max` down to `min` at which `fits` says
 * the line fits, or `min` if none does. Fitting only gets easier as the text
 * gets smaller, so this is a binary search: a handful of layouts per line.
 */
export function fitFontSize(fits: (px: number) => boolean, max = SCRIPT_MAX_PX, min = SCRIPT_MIN_PX): number {
  let lo = Math.ceil(min)
  let hi = Math.floor(max)
  if (hi <= lo) return lo
  if (fits(hi)) return hi
  // Invariant: `hi` doesn't fit; everything below `lo` is out of range.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (mid === lo) break
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** Whether a box's content fits inside it, from its measured sizes. */
export function contentFits(box: { scrollHeight: number; clientHeight: number; scrollWidth: number; clientWidth: number }): boolean {
  return box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth
}
