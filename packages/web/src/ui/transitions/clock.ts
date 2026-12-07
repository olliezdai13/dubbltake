/**
 * Transitions run on the host's clock, not on timers of their own. The game
 * state says when a phase was entered (`enteredAt`, the start of its lead-in)
 * and when its content starts (`startsAt`). Every browser works out the same
 * moment of the same animation from those, so a player who re-joins mid-way
 * sees the curtains exactly where everyone else does.
 *
 * The timing maths is pure (and tested); the hooks just re-render on each
 * animation frame while something is moving.
 */

import { LEAD_IN_MS } from "@dubbltake/shared"
import { useEffect, useRef, useState } from "react"

/** A phase's lead-in, on the host clock (ms since epoch). */
export interface LeadIn {
  /** When the phase began: its transition starts here. */
  enteredAt: number
  /** When its content starts, once the transition is over. */
  startsAt: number
}

/** Reads the host clock. `GameClient.hostNow` fits. */
export type HostClock = () => number

/** Whether the page is on screen. Hidden tabs get no animation frames. */
export function pageVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible"
}

/** While a tab is hidden, how often the clock still moves on, so the screen is current the moment it's shown. */
const HIDDEN_TICK_MS = 1000

/**
 * The host time, re-rendering every animation frame until `until` (host
 * ms) has passed. With no `until` it keeps ticking while mounted.
 *
 * Hidden tabs get no animation frames, so while hidden it ticks on a slow
 * timer instead, and it jumps to the current time as soon as the tab is
 * shown again. Everything timed from it (curtains, countdowns, which screen
 * shows) is then where it should be, rather than resuming from where the tab
 * was hidden.
 */
export function useHostTime(hostNow: HostClock, until?: number): number {
  const [now, setNow] = useState(hostNow)
  useEffect(() => {
    let frame = 0
    const running = () => until === undefined || hostNow() <= until
    const tick = () => {
      setNow(hostNow())
      frame = running() ? requestAnimationFrame(tick) : 0
    }
    const onVisibility = () => {
      cancelAnimationFrame(frame)
      tick()
    }
    frame = requestAnimationFrame(tick)
    const timer = setInterval(() => {
      if (!pageVisible()) setNow(hostNow())
    }, HIDDEN_TICK_MS)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [hostNow, until])
  return now
}

/**
 * The longest clock step that still counts as watching a mark go by. Frames
 * are ~16 ms apart; anything much longer means the tab was hidden or
 * stalled, and the marks in between were missed, not seen.
 */
export const MAX_CROSSING_STEP_MS = 500

/**
 * The marks the clock passed going from `before` to `now`, by index. None
 * if the step was a jump (longer than MAX_CROSSING_STEP_MS), so catching up
 * after a hidden tab doesn't fire every sound it missed at once.
 */
export function crossedMarks(before: number, now: number, marks: readonly number[]): number[] {
  if (now - before > MAX_CROSSING_STEP_MS) return []
  return marks.flatMap((mark, i) => (before < mark && mark <= now ? [i] : []))
}

/**
 * Calls `onCross(i)` when the clock passes `marks[i]` while mounted and on
 * screen. Marks already behind the clock on the first render, or passed
 * while the tab was hidden, are skipped, so arriving late or coming back to
 * the tab doesn't fire a burst of sounds.
 */
export function useCrossings(now: number, marks: readonly number[], onCross: (index: number) => void): void {
  const prev = useRef(now)
  const cb = useRef(onCross)
  cb.current = onCross
  useEffect(() => {
    const before = prev.current
    prev.current = now
    if (!pageVisible()) return
    for (const i of crossedMarks(before, now, marks)) cb.current(i)
  }, [now, marks])
}

/** 0 to 1 through `[from, to]`, clamped. */
export function progress(now: number, from: number, to: number): number {
  if (to <= from) return now >= to ? 1 : 0
  return Math.min(1, Math.max(0, (now - from) / (to - from)))
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export const easeOutBack = (t: number) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

/**
 * A covering transition (curtains, wipe): close over the old screen, hold
 * while the new one swaps in behind, then open. Times are ms after
 * `enteredAt`.
 */
export interface CoverTiming {
  closeMs: number
  holdMs: number
  openMs: number
}

// The totals come from the engine's LEAD_IN_MS, the one source of truth for
// lead-ins; only the split into close, hold and open is decided here.
export const CURTAIN_TIMING: CoverTiming = { closeMs: 650, holdMs: 350, openMs: LEAD_IN_MS.curtains - 1000 }
export const WIPE_TIMING: CoverTiming = { closeMs: 650, holdMs: 200, openMs: LEAD_IN_MS.wipe - 850 }
/** The film-leader countdown, in whole seconds. */
export const FILM_LEADER_SEC = LEAD_IN_MS.filmLeader / 1000

export function coverTotalMs(t: CoverTiming): number {
  return t.closeMs + t.holdMs + t.openMs
}

/**
 * How long a phase's lead-in is (`startsAt - enteredAt`) when a cover
 * fronts a countdown: the cover closes, holds and opens onto the film
 * leader (holding on its first number), then the countdown runs, ending on
 * the scene's first frame. The new screen stays hidden for all of it.
 */
export function countdownLeadInMs(t: CoverTiming, countdownSec: number): number {
  return coverTotalMs(t) + countdownSec * 1000
}

/** How covered the stage is, 0 (open) to 1 (closed), `elapsed` ms into a covering transition. */
export function coverAmount(elapsed: number, t: CoverTiming): number {
  if (elapsed < 0) return 0
  if (elapsed < t.closeMs) return easeInOut(elapsed / t.closeMs)
  if (elapsed < t.closeMs + t.holdMs) return 1
  const open = (elapsed - t.closeMs - t.holdMs) / t.openMs
  return open >= 1 ? 0 : 1 - easeInOut(open)
}

/** Whether a covering transition has reached the point where the new screen swaps in behind it. */
export function coverSwapped(elapsed: number, t: CoverTiming): boolean {
  return elapsed >= t.closeMs
}

/** For the film-leader countdown: the number to show, or null outside the countdown. */
export function leaderNumber(now: number, startsAt: number, from: number): number | null {
  const left = startsAt - now
  if (left <= 0 || left > from * 1000) return null
  return Math.ceil(left / 1000)
}
