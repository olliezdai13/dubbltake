/**
 * Icons only the lobby uses, drawn by the kit's rules and with its stroke
 * styles (ui/icons.tsx, header comment). Kept here so the kit stays small.
 */

import type { ReactNode } from "react"
import { STROKE, STROKE_DENSE } from "../../ui/icons"

export type LobbyIconName =
  | "up"
  | "down"
  | "trash"
  | "upload"
  | "save"
  | "box"
  | "clock"
  | "stopwatch"
  | "people"
  | "retry"
  | "plus"
  | "warning"
  | "help"
  | "search"
  | "back"
  | "film"
  | "bookmark"
  | "bookmarked"
  | "library"
  | "ask"
  | "grip"
  | "hand"
  | "infinity"

const PATHS: Record<LobbyIconName, ReactNode> = {
  up: <path d="M6 14l6-6 6 6" {...STROKE} />,
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" {...STROKE} />
      <path d="M9.6 9.6a2.5 2.5 0 114 2c-.9.6-1.6 1.1-1.6 2.2M12 16.8v.01" {...STROKE} />
    </>
  ),
  warning: (
    <>
      <path d="M12 3.5L21 19.5H3z" {...STROKE} />
      <path d="M12 9.5v4.5M12 17v.01" {...STROKE} />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" {...STROKE} />,
  down: <path d="M6 10l6 6 6-6" {...STROKE} />,
  back: <path d="M19 12H5.5M11 6l-6 6 6 6" {...STROKE} />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" {...STROKE} />
      <path d="M15 15l5 5" {...STROKE} />
    </>
  ),
  film: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2.5" {...STROKE} />
      <path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4" {...STROKE_DENSE} />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V4.5h5V7" {...STROKE} />
      <path d="M6.5 7l1 12.5h9l1-12.5" {...STROKE} />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4M7 8.5L12 4l5 4.5" {...STROKE} />
      <path d="M4.5 15v4.5h15V15" {...STROKE} />
    </>
  ),
  save: (
    <>
      <path d="M12 4v11M7 10.5L12 15l5-4.5" {...STROKE} />
      <path d="M4.5 15v4.5h15V15" {...STROKE} />
    </>
  ),
  box: (
    <>
      <path d="M4 8l8-4 8 4v8l-8 4-8-4z" {...STROKE} />
      <path d="M4 8l8 4 8-4M12 12v8" {...STROKE} />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" {...STROKE} />
      <path d="M12 8v4.5l3 2" {...STROKE} />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8.5" r="3" {...STROKE} />
      <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" {...STROKE} />
      <path d="M15.5 5.8a3 3 0 010 5.4M17.5 14.4c1.8.7 3 2.3 3 4.6" {...STROKE} />
    </>
  ),
  stopwatch: (
    <>
      <circle cx="12" cy="13.5" r="7.5" {...STROKE} />
      <path d="M12 13.5V9.5M10 2.5h4M18.5 6.5l1.5-1.5" {...STROKE} />
    </>
  ),
  retry: (
    <>
      <path d="M19 12a7 7 0 11-2.05-4.95" {...STROKE} />
      <path d="M19 4.5v4h-4" {...STROKE} />
    </>
  ),
  /** Keep in my library. */
  bookmark: <path d="M7 4h10v16l-5-4-5 4z" {...STROKE} />,
  bookmarked: <path d="M7 4h10v16l-5-4-5 4z" {...STROKE} fill="currentColor" />,
  /** The Scene library: a stack of videos, a play button on the top one. */
  library: (
    <>
      <rect x="7.5" y="2.75" width="13.75" height="13.75" rx="2.75" {...STROKE_DENSE} />
      <path d="M3 7.25v11a2.75 2.75 0 002.75 2.75h11" {...STROKE_DENSE} />
      <path d="M12.4 6.6v6.3l5.1-3.15z" {...STROKE_DENSE} />
    </>
  ),
  /** Drag me: two columns of dots. */
  grip: (
    <>
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="9" cy={y} r="1.8" fill="currentColor" />
          <circle cx="15" cy={y} r="1.8" fill="currentColor" />
        </g>
      ))}
    </>
  ),
  /** Players pick: a raised hand. */
  hand: (
    <>
      <path d="M8.5 12.5V6a1.5 1.5 0 013 0v5M11.5 11V4.5a1.5 1.5 0 013 0V11M14.5 11V6a1.5 1.5 0 013 0v7" {...STROKE_DENSE} />
      <path d="M17.5 13v1.5a6 6 0 01-6 6h-.3a5.5 5.5 0 01-4.7-2.7L4.4 14.2a1.5 1.5 0 012.5-1.6l1.6 2V12.5" {...STROKE_DENSE} />
    </>
  ),
  /** No time limit: an infinity loop. */
  infinity: <path d="M12 12c-1.8-2.4-3.3-3.8-5.3-3.8a3.8 3.8 0 000 7.6c2 0 3.5-1.4 5.3-3.8s3.3-3.8 5.3-3.8a3.8 3.8 0 010 7.6c-2 0-3.5-1.4-5.3-3.8z" {...STROKE} />,
  /** Get it: an arrow down into a tray. */
  ask: (
    <>
      <path d="M12 4v10M7.5 9.5L12 14l4.5-4.5" {...STROKE} />
      <path d="M5 16v4h14v-4" {...STROKE} />
    </>
  ),
}

export function LobbyIcon({ name, size = 20 }: { name: LobbyIconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="lb-icon">
      {PATHS[name]}
    </svg>
  )
}
