/**
 * Inline SVG icons, drawn chunky to match the thick outlines elsewhere.
 * They take `currentColor`, so they follow the button they sit in. The
 * lobby's own icons (screens/lobby/lobby-icons.tsx) follow the same rules.
 *
 * The rules, so new icons match:
 * - Drawn on a 24-unit grid (viewBox 0 0 24 24), never scaled down from a
 *   bigger source with a transform. Keep about 2 units clear at the edges,
 *   counting half the stroke.
 * - Lines use `STROKE`: weight 3 (ICON_STROKE), round caps and joins.
 *   Icons with lots of close detail (a film strip's sprockets, a waveform)
 *   use `STROKE_DENSE`, weight 2.5. No other weights.
 * - Solid shapes (a mic's head, a play triangle, a speaker cone) use
 *   `FILLED`: filled, with a thin round outline (ICON_FILL_EDGE) only to
 *   soften their corners. Fill where a shape is small and needs to read as
 *   one blob, stroke everything else.
 * - Some icons always mean one thing: `custom` (a pencil crossed with a
 *   ruler) is a custom scene, made by a player in the scene editor,
 *   wherever one is marked.
 */

import type { ReactNode, SVGProps } from "react"

export type IconName =
  | "record"
  | "stop"
  | "play"
  | "original"
  | "next"
  | "previous"
  | "finish"
  | "skip"
  | "cog"
  | "mic"
  | "volume"
  | "mute"
  | "check"
  | "crown"
  | "copy"
  | "door"
  | "ticket"
  | "return"
  | "restart"
  | "send"
  | "close"
  | "download"
  | "star"
  | "players"
  | "chat"
  | "pause"
  | "plus"
  | "trash"
  | "lock"
  | "unlock"
  | "upload"
  | "film"
  | "wave"
  | "dice"
  | "edit"
  | "speaker"
  | "headphones"
  | "more"
  | "custom"
  | "sparkle"
  | "trim"

/** The main line weight. */
export const ICON_STROKE = 3
/** The weight for icons with lots of close detail. */
export const ICON_STROKE_DENSE = 2.5
/** The outline that rounds a filled shape's corners. */
export const ICON_FILL_EDGE = 2

export const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: ICON_STROKE, strokeLinecap: "round", strokeLinejoin: "round" } as const
export const STROKE_DENSE = { ...STROKE, strokeWidth: ICON_STROKE_DENSE } as const
export const FILLED = { fill: "currentColor", stroke: "currentColor", strokeWidth: ICON_FILL_EDGE, strokeLinejoin: "round" } as const

const PATHS: Record<IconName, ReactNode> = {
  speaker: (
    <>
      {/* A desk speaker: a box with a woofer and a tweeter. */}
      <rect x="5.5" y="3" width="13" height="18" rx="3" {...STROKE} />
      <circle cx="12" cy="14.5" r="3" fill="currentColor" />
      <circle cx="12" cy="7.5" r="1.4" fill="currentColor" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 15v-3a8 8 0 0 1 16 0v3" {...STROKE} />
      <rect x="3" y="13.5" width="5" height="7" rx="2" {...FILLED} />
      <rect x="16" y="13.5" width="5" height="7" rx="2" {...FILLED} />
    </>
  ),
  pause: (
    <>
      <rect x="6" y="5" width="4" height="14" rx="1.5" fill="currentColor" />
      <rect x="14" y="5" width="4" height="14" rx="1.5" fill="currentColor" />
    </>
  ),
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" {...STROKE} />
      <circle cx="9" cy="9" r="1.6" fill="currentColor" />
      <circle cx="15" cy="9" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="9" cy="15" r="1.6" fill="currentColor" />
      <circle cx="15" cy="15" r="1.6" fill="currentColor" />
    </>
  ),
  edit: <path d="M15.5 4.5l4 4L9 19l-5 1 1-5zM13 7l4 4" {...STROKE_DENSE} />,
  plus: <path d="M12 5v14M5 12h14" {...STROKE} />,
  trash: <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5" {...STROKE_DENSE} />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" {...STROKE} />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" {...STROKE_DENSE} />
      <path d="M8 10.5V8a4 4 0 0 1 7.5-2" {...STROKE_DENSE} />
    </>
  ),
  upload: <path d="M12 16V5M7 9.5l5-5 5 5M5 20h14" {...STROKE} />,
  film: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" {...STROKE_DENSE} />
      <path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5" {...STROKE_DENSE} />
    </>
  ),
  wave: <path d="M3 12h2M7 8v8M11 4v16M15 7v10M19 10v4M21 12h0" {...STROKE_DENSE} />,
  trim: (
    <>
      {/* Scissors: two finger loops and crossed blades. */}
      <circle cx="6" cy="6.5" r="3" {...STROKE_DENSE} />
      <circle cx="6" cy="17.5" r="3" {...STROKE_DENSE} />
      <path d="M8.5 8.2L20 18M8.5 15.8L20 6" {...STROKE_DENSE} />
    </>
  ),
  record: <circle cx="12" cy="12" r="7" fill="currentColor" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" />,
  play: <path d="M8 5.5v13l10.5-6.5z" {...FILLED} />,
  original: (
    <>
      {/* A film frame with a speech wave: "hear the original line". */}
      <rect x="3" y="5" width="18" height="14" rx="3" {...STROKE} />
      <path d="M8 10v4M12 8.5v7M16 10v4" {...STROKE} />
    </>
  ),
  next: <path d="M9 5l7 7-7 7" {...STROKE} />,
  download: <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" {...STROKE} />,
  previous: <path d="M15 5l-7 7 7 7" {...STROKE} />,
  finish: (
    <>
      <path d="M6 21V4" {...STROKE} />
      <path d="M6 4h11l-2.5 4L17 12H6" {...FILLED} />
    </>
  ),
  skip: (
    <>
      <path d="M5 6l8 6-8 6z" {...FILLED} />
      <path d="M18 6v12" {...STROKE} />
    </>
  ),
  // A six-tooth gear with a hole in the middle.
  cog: (
    <>
      <path d="M10.07 5.27L10.3 2.35L13.7 2.35L13.93 5.27A7 7 0 0 1 16.86 6.96L19.51 5.7L21.21 8.65L18.79 10.31A7 7 0 0 1 18.79 13.69L21.21 15.35L19.51 18.3L16.86 17.04A7 7 0 0 1 13.93 18.73L13.7 21.65L10.3 21.65L10.07 18.73A7 7 0 0 1 7.14 17.04L4.49 18.3L2.79 15.35L5.21 13.69A7 7 0 0 1 5.21 10.31L2.79 8.65L4.49 5.7L7.14 6.96A7 7 0 0 1 10.07 5.27Z" {...STROKE} />
      <circle cx="12" cy="12" r="2.8" {...STROKE} />
    </>
  ),
  // An arrow pointing back, its tail curling down.
  return: <path d="M9 4.5L4 9.5l5 5M4.5 9.5h9a6.5 6.5 0 0 1 6.5 6.5v3.5" {...STROKE} />,
  // A circle nearly closed, its arrow running back round to the start.
  restart: <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M6.5 3v4h4" {...STROKE} />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" {...STROKE} />
    </>
  ),
  volume: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" {...FILLED} />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" {...STROKE} />
    </>
  ),
  mute: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" {...FILLED} />
      <path d="M16 9.5l5 5M21 9.5l-5 5" {...STROKE} />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7" {...STROKE} />,
  // A custom scene, always: a pencil (solid) crossed over a ruler.
  custom: (
    <>
      <path d="M7.8 4.2L19.8 16.2L16.2 19.8L4.2 7.8Z" {...STROKE_DENSE} />
      <path d="M10.8 7.2l-1.4 1.4M13.8 10.2l-1.4 1.4M16.8 13.2l-1.4 1.4" {...STROKE_DENSE} />
      <path d="M5 19L6.4 14.4L15.8 5L19 8.2L9.6 17.6Z" {...FILLED} />
    </>
  ),
  // Three dots in a row: more things to do with this.
  more: (
    <>
      <circle cx="5.5" cy="12" r="2.2" fill="currentColor" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      <circle cx="18.5" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  crown: (
    <path d="M3.5 8l4.5 4 4-6.5 4 6.5 4.5-4-1.8 10H5.3z" {...FILLED} />
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="3" {...STROKE} />
      <path d="M16 4.5H7A2.5 2.5 0 0 0 4.5 7v9" {...STROKE} />
    </>
  ),
  ticket: (
    <>
      <path d="M3.5 6.5h17v3.5a2 2 0 0 0 0 4v3.5h-17V14a2 2 0 0 0 0-4z" {...STROKE} />
      <path d="M14.5 8.5v1.5M14.5 11.25v1.5M14.5 14v1.5" {...STROKE} />
    </>
  ),
  door: (
    <>
      <path d="M14 4H6v16h8" {...STROKE} />
      <path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" {...STROKE} />
    </>
  ),
  send: <path d="M4 12l16-7-6 16-3-6.5z" {...FILLED} />,
  close: <path d="M6 6l12 12M18 6L6 18" {...STROKE} />,
  players: (
    <>
      <circle cx="9" cy="8.5" r="3.5" fill="currentColor" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6z" {...FILLED} />
      <circle cx="16.5" cy="7.5" r="2.8" {...STROKE_DENSE} />
      <path d="M17.5 13.2c2.4.4 4 2.4 4 5.3" {...STROKE_DENSE} />
    </>
  ),
  chat: (
    <path
      d="M5 4.5h14a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5h-7l-5 3.5v-3.5H5A2.5 2.5 0 0 1 2.5 15V7A2.5 2.5 0 0 1 5 4.5z"
      {...STROKE}
    />
  ),
  // Always butter with an ink outline (trophies), whatever the text colour around it.
  star: (
    <path
      d="M12 2.8l2.85 5.9 6.45.9-4.7 4.5 1.15 6.4L12 17.5l-5.75 3 1.15-6.4-4.7-4.5 6.45-.9z"
      fill="var(--c-butter)"
      stroke="var(--c-ink)"
      strokeWidth={ICON_FILL_EDGE}
      strokeLinejoin="round"
    />
  ),
  // A pair of four-point sparkles, for AI-assisted steps.
  sparkle: (
    <>
      <path d="M10.5 5Q10.5 13 18.5 13Q10.5 13 10.5 21Q10.5 13 2.5 13Q10.5 13 10.5 5Z" {...FILLED} />
      <path d="M18.5 2.5Q18.5 6 22 6Q18.5 6 18.5 9.5Q18.5 6 15 6Q18.5 6 18.5 2.5Z" fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" />
    </>
  ),
}

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName
  size?: number
}

export function Icon({ name, size = 24, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
      {PATHS[name]}
    </svg>
  )
}

export const ICON_NAMES = Object.keys(PATHS) as IconName[]
