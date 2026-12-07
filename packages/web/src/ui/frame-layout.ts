/**
 * Which side panels of the AppFrame fit beside the stage at a given width.
 * Pure, so it's easy to test and the same at any width a page or iframe gives
 * the frame.
 *
 * The side panels never shrink. When the frame gets too thin for the stage, a
 * panel collapses into a small expand button on a narrow rail at the edge
 * instead. Chat (right) goes first; the players (left) panel only on an even
 * narrower frame.
 *
 * These numbers are mirrored as custom properties on.dt-frame in ui.css. Change
 * both together.
 */

export const FRAME_SIZES = {
  /** Padding around the grid, inside the frame. */
  pad: 20,
  /** Gap between the grid's columns. */
  gap: 20,
  /** Players panel (and ticket stub). Fixed. */
  left: 260,
  /** Chat panel. Fixed. */
  right: 300,
  /** The rail a collapsed panel's expand button sits on. */
  rail: 52,
  /** The narrowest comfortable stage: screens lay out by @container stage. */
  stageMin: 600,
} as const

function widthFor(left: number, right: number): number {
  const { pad, gap, stageMin } = FRAME_SIZES
  return 2 * pad + left + gap + stageMin + gap + right
}

/** At this frame width and up, both panels sit docked beside the stage (1240px). */
export const FULL_LAYOUT_MIN_WIDTH = widthFor(FRAME_SIZES.left, FRAME_SIZES.right)

/** Below FULL_LAYOUT_MIN_WIDTH chat collapses; below this one the players panel does too (992px). */
export const LEFT_DOCKED_MIN_WIDTH = widthFor(FRAME_SIZES.left, FRAME_SIZES.rail)

/** With both panels collapsed, this is the narrowest frame that still gives the stage its minimum (784px). Below it the frame goes compact (phones). */
export const FRAME_MIN_WIDTH = widthFor(FRAME_SIZES.rail, FRAME_SIZES.rail)

export interface FrameLayout {
  leftCollapsed: boolean
  rightCollapsed: boolean
  /**
   * A phone-sized frame: too thin even for both rails beside the stage, or
   * too short for the desktop layout (a phone held sideways).
   * The stage fills the screen under a slim top bar, and the panels slide
   * up from the bottom as sheets. Both panels are always collapsed here.
   */
  compact: boolean
}

/** A frame shorter than this goes compact too, like a phone held sideways (500px). */
export const COMPACT_MAX_HEIGHT = 500

/** The layout for a frame `width` by `height` pixels (the frame's own box, padding included). */
export function frameLayout(width: number, height = Infinity): FrameLayout {
  const compact = width < FRAME_MIN_WIDTH || height < COMPACT_MAX_HEIGHT
  return {
    leftCollapsed: compact || width < LEFT_DOCKED_MIN_WIDTH,
    rightCollapsed: compact || width < FULL_LAYOUT_MIN_WIDTH,
    compact,
  }
}

/**
 * Whether a compact frame is a phone held sideways. Both must agree: the
 * device's own rotation (`screen.orientation.type`, or null if unknown),
 * which an on-screen keyboard never changes, and the window being wider than
 * tall. Checking the window alone would flip a portrait phone sideways
 * whenever the keyboard opens and leaves it wider than tall; checking the
 * rotation alone would call every window on a desktop (always landscape) sideways.
 */
export function isSideways(orientationType: string | null, width: number, height: number): boolean {
  const deviceLandscape = orientationType == null ? true : orientationType.startsWith("landscape")
  return deviceLandscape && width > height
}

/** A key for one new thing in a side panel, such as a chat message id. */
export type ActivityKey = string | number

/**
 * How many activity keys arrived after `seen`, the last key seen. Keys are in
 * arrival order. If `seen` is no longer in the list (history was trimmed past
 * it) or nothing was seen yet, every key counts.
 */
export function unreadCount(keys: readonly ActivityKey[], seen: ActivityKey | null | undefined): number {
  const at = seen == null ? -1 : keys.lastIndexOf(seen)
  return keys.length - (at + 1)
}

/** The unread count as the expand button shows it: capped, e.g. "9+". */
export function unreadLabel(count: number, cap = 9): string {
  return count > cap ? `${cap}+` : String(count)
}
