/**
 * Space plays or pauses, and does nothing else: it never presses the focused
 * button or ticks the focused checkbox. Typing in a text field is left alone,
 * and so is Space with a modifier (a system or browser shortcut).
 * Used by the editor and by the trim before processing.
 *
 * Other shortcuts of the page (the editor's Escape and Delete) can go
 * through here too.
 *
 * A control focused by clicking it (a trim handle, a button) loses focus on
 * Space or a shortcut: a key press would otherwise make the browser draw its
 * focus ring, as if the key had been meant for it. One reached with Tab
 * keeps its focus, so keyboard users don't lose their place.
 */

import { useEffect, useRef } from "react"

/** Input types that don't take typed text, so Space there plays or pauses. */
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"])

/** What isTyping needs to know about where a key was pressed. */
export interface KeyTarget {
  tagName: string
  /** An input's type. */
  type?: string
  isContentEditable?: boolean
}

/** Whether keys pressed in `target` are typing: a text field, text area or editable text. */
export function isTyping(target: KeyTarget): boolean {
  const tag = target.tagName.toUpperCase()
  if (tag === "INPUT") return !NON_TEXT_INPUTS.has((target.type ?? "text").toLowerCase())
  return tag === "TEXTAREA" || target.isContentEditable === true
}

/** Whether keys pressed in `target` (an event's target) are typing. */
export function isTypingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && isTyping(target as HTMLElement & { type?: string })
}

/** Whether a key press is a plain Space, with no modifier. */
export function isPlainSpace(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): boolean {
  return e.key === " " && !e.metaKey && !e.ctrlKey && !e.altKey
}

/** Whether Space or a shortcut should take focus off `target`: a control the pointer focused, not a text field. */
export function dropsFocusOnKey(focusedByPointer: boolean, target: KeyTarget): boolean {
  return focusedByPointer && target.tagName.toUpperCase() !== "BODY" && !isTyping(target)
}

/**
 * While `active`, Space calls `onSpace` once per press (not while held).
 * `onShortcut` sees every other key pressed outside a text field and says
 * whether it was one of the page's shortcuts.
 */
export function useSpaceToPlay(active: boolean, onSpace: () => void, onShortcut?: (e: KeyboardEvent) => boolean) {
  const latest = useRef({ onSpace, onShortcut })
  useEffect(() => {
    latest.current = { onSpace, onShortcut }
  })
  /** Whether focus last moved by pointer rather than Tab. Most people use a pointer, so that's the guess until Tab is pressed. */
  const focusedByPointer = useRef(true)
  useEffect(() => {
    if (!active) return
    const onPointerDown = () => {
      focusedByPointer.current = true
    }
    const dropFocus = () => {
      const focused = document.activeElement
      if (focused instanceof HTMLElement && dropsFocusOnKey(focusedByPointer.current, focused)) focused.blur()
    }
    // Space is caught first, so no control acts on it.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") focusedByPointer.current = false
      if (!isPlainSpace(e) || isTypingIn(e.target)) return
      e.preventDefault()
      dropFocus()
      if (!e.repeat) latest.current.onSpace()
    }
    // Shortcuts come last, so a control that handles a key itself (stopping it) keeps it.
    const onShortcutKey = (e: KeyboardEvent) => {
      if (isPlainSpace(e) || isTypingIn(e.target)) return
      if (latest.current.onShortcut?.(e)) dropFocus()
    }
    // A focused button clicks when Space comes back up: stop that too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (isPlainSpace(e) && !isTypingIn(e.target)) e.preventDefault()
    }
    window.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keydown", onShortcutKey)
    window.addEventListener("keyup", onKeyUp, true)
    return () => {
      window.removeEventListener("keydown", onShortcutKey)
      window.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
    }
  }, [active])
}
