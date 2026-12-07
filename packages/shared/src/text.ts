/**
 * Plain one-line text, for anything a person types that others see: player
 * names, chat, scene titles, role names and script lines. No line breaks,
 * tabs or control characters, no invisible characters that hide text or
 * flip its direction, single spaces, no spaces at either end, and a sane
 * length. Used live in inputs (typingText) and when text is saved or
 * arrives from someone else (oneLine).
 */

/** Longest text of each kind, in characters. Generous: only extreme outliers are cut. */
export const TEXT_LIMITS = {
  playerName: 24,
  roleName: 40,
  sceneTitle: 80,
  /** The film or show a scene is cut from. */
  sourceTitle: 80,
  line: 500,
  chat: 500,
} as const

// Control characters (line breaks and tabs included) become spaces.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g
// Zero-width and direction-override characters are dropped (U+200D stays: emoji like 👨‍👩‍👧 need it).
const INVISIBLE = /[\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g
const SPACES = /\s+/g

/** The text cleaned and trimmed, cut to `maxLength` characters (never mid-emoji). */
export function oneLine(value: string, maxLength: number): string {
  return cut(collapse(value).trim(), maxLength).trim()
}

/**
 * The same, for an input while it's being typed in: a space at the end
 * stays (the next word is coming), leading spaces don't.
 */
export function typingText(value: string, maxLength: number): string {
  return cut(collapse(value).trimStart(), maxLength)
}

function collapse(value: string): string {
  return value.replace(CONTROL, " ").replace(INVISIBLE, "").replace(SPACES, " ")
}

function cut(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  const chars = Array.from(text)
  return chars.length <= maxLength ? text : chars.slice(0, maxLength).join("")
}
