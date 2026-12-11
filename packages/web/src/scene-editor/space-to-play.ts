/**
 * Space plays or pauses, and does nothing else: it never presses the focused
 * button or ticks the focused checkbox. Typing in a text field is left alone.
 * Used by the editor and by the trim before processing.
 */

import { useEffect, useRef } from "react"

/** Input types that don't take typed text, so Space there plays or pauses. */
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"])

/** Whether keys pressed in `target` are typing: a text field, text area or editable text. */
export function isTypingIn(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type)
  return target instanceof HTMLElement && target.closest("textarea, [contenteditable='true']") !== null
}

/** While `active`, Space calls `onSpace` once per press (not while held). */
export function useSpaceToPlay(active: boolean, onSpace: () => void) {
  const latest = useRef(onSpace)
  useEffect(() => {
    latest.current = onSpace
  })
  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== " " || isTypingIn(e.target)) return
      e.preventDefault()
      if (!e.repeat) latest.current()
    }
    // A focused button clicks when Space comes back up: stop that too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && !isTypingIn(e.target)) e.preventDefault()
    }
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
    }
  }, [active])
}
