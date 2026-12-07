import { LEAD_IN_MS } from "@dubbltake/shared"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { playSfx } from "../../sfx/sfx"
import {
  coverAmount,
  coverSwapped,
  coverTotalMs,
  CURTAIN_TIMING,
  pageVisible,
  useCrossings,
  useHostTime,
  WIPE_TIMING,
  type CoverTiming,
  type HostClock,
} from "./clock"

/**
 * How a screen arrives:
 * - curtains: major phase changes. Curtains close over the old screen, the
 *   new one swaps in behind them, and they open.
 * - wipe: a dark panel sweeps across, for the switch into the studio.
 * - swap: the old screen shrinks and fades, the new one grows in. Fast.
 * - none: just appears.
 */
export type StageTransition = "curtains" | "wipe" | "swap" | "none"

export type Theme = "bright" | "dark"

export type StageTone = "red" | "calm"

export interface StageProps {
  /** Changes when the screen changes, e.g. the phase. A new key runs the transition. */
  screenKey: string
  /** How this screen arrives. */
  transition?: StageTransition
  /** Host clock: when this screen's phase began. Covering transitions are timed from here. */
  enteredAt: number
  hostNow: HostClock
  /** This screen's theme. Switches with the screen, hidden behind a covering transition. */
  theme?: Theme
  /** "calm" gives a bright screen a white stage instead of red (the lobby). */
  tone?: StageTone
  /**
   * Host clock: when this screen's content starts. Given, nothing of the new
   * screen shows before it, whatever the transition, so a cover and
   * countdown (curtains, then the film leader) fronting it can't give it
   * away. Leave it out for screens that show as soon as they arrive.
   */
  startsAt?: number
  /** Drawn over the screen and under the transition, e.g. a FilmLeader, Splash or FloatingReactions. */
  overlay?: ReactNode
  /**
   * Called with the theme the stage is showing, on mount and whenever it
   * changes. Behind a covering transition that is only once the cover has
   * closed. Feed it to AppFrame's `theme`, so the side panels and the
   * background switch in the same frame as the stage, hidden behind the
   * cover, rather than the moment the phase changes.
   */
  onShownThemeChange?: (theme: Theme) => void
  children: ReactNode
}

function timingOf(transition: StageTransition): CoverTiming | null {
  if (transition === "curtains") return CURTAIN_TIMING
  if (transition === "wipe") return WIPE_TIMING
  return null
}

/** How long a transition takes: the engine's lead-in for it (LEAD_IN_MS in @dubbltake/shared). */
export function transitionMs(transition: StageTransition): number {
  return transition === "none" ? 0 : LEAD_IN_MS[transition]
}

/**
 * The main area's content, changing screens with a transition. Everything
 * is computed from `enteredAt` on the host clock, so all players see the
 * same frame. Until a covering transition has closed, the old screen stays
 * up (as it last looked).
 */
export function Stage({ screenKey, transition = "swap", enteredAt, hostNow, theme, tone = "red", startsAt, overlay, onShownThemeChange, children }: StageProps) {
  const timing = timingOf(transition)
  const coverEnd = enteredAt + (timing ? coverTotalMs(timing) : 0)
  const now = useHostTime(hostNow, Math.max(coverEnd, startsAt ?? 0) + 50)
  const elapsed = now - enteredAt

  const current = { key: screenKey, node: children, theme, tone }
  const last = useRef(current)
  const holdOld = timing !== null && last.current.key !== screenKey && !coverSwapped(elapsed, timing)
  const shown = holdOld ? last.current : current
  // The new screen is mounted (so it can load) but invisible until its content starts.
  const hidden = !holdOld && startsAt !== undefined && now < startsAt
  useEffect(() => {
    if (!holdOld) last.current = { key: screenKey, node: children, theme, tone }
  })
  // The stage wears the look of the screen actually mounted on it, which
  // AnimatePresence only swaps in once the old one has finished leaving. So
  // an old screen never repaints in the new theme while it shrinks away (a
  // swap), and the theme flips behind the cover (curtains, wipe).
  const [look, setLook] = useState<ScreenLook>({ theme: shown.theme, tone: shown.tone })
  // A layout effect, so the frame's re-render lands before this frame is
  // painted: the stage and the frame never show different themes on screen.
  const onTheme = useRef(onShownThemeChange)
  onTheme.current = onShownThemeChange
  useLayoutEffect(() => {
    if (look.theme) onTheme.current?.(look.theme)
  }, [look.theme])

  // Sounds, on the same clock as the motion.
  const marks = timing === CURTAIN_TIMING ? [enteredAt, enteredAt + timing.closeMs + timing.holdMs] : timing ? [enteredAt] : []
  useCrossings(now, marks, () => playSfx(transition === "curtains" ? "curtain" : "whoosh"))
  const firstKey = useRef(screenKey)
  useEffect(() => {
    if (transition === "swap" && screenKey !== firstKey.current) playSfx("whoosh", { volume: 0.35 })
    firstKey.current = screenKey
  }, [screenKey, transition])

  const cover = timing ? coverAmount(elapsed, timing) : 0
  const swap = transition === "swap"
  const presenceKey = useFreshPresenceOnReturn(shown.key)

  return (
    <div className="dt-stage" data-theme={look.theme} data-tone={look.tone} data-screen={shown.key}>
      <AnimatePresence key={presenceKey} mode="wait" initial={false}>
        <motion.div
          key={shown.key}
          className="dt-stage-screen"
          style={hidden ? { visibility: "hidden" } : undefined}
          initial={swap ? { scale: 0.92, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1, transition: { type: "spring", stiffness: 600, damping: 40 } }}
          exit={swap ? { scale: 0.9, opacity: 0, transition: { duration: 0.12, ease: "easeIn" } } : { opacity: 1, transition: { duration: 0 } }}
        >
          <LookOnMount theme={shown.theme} tone={shown.tone} onLook={setLook} />
          {shown.node}
        </motion.div>
      </AnimatePresence>
      {overlay}
      {transition === "curtains" && cover > 0 && <Curtains amount={cover} />}
      {transition === "wipe" && timing && cover > 0 && <Wipe amount={cover} opening={elapsed > timing.closeMs + timing.holdMs} />}
    </div>
  )
}

interface ScreenLook {
  theme: Theme | undefined
  tone: StageTone
}

/**
 * Sets the stage's look to its screen's when the screen mounts (and if its
 * look changes while it's up), before the frame paints. A screen on its way
 * out is frozen by AnimatePresence, so it never sets the look again.
 */
function LookOnMount({ theme, tone, onLook }: ScreenLook & { onLook: (look: ScreenLook) => void }) {
  useLayoutEffect(() => {
    onLook({ theme, tone })
  }, [theme, tone, onLook])
  return null
}

/**
 * A key for the stage's AnimatePresence that changes when the tab comes back
 * on screen after the screen changed while it was hidden. Hidden tabs get no
 * animation frames, so the old screen's exit (and the new one's entrance)
 * would otherwise only play once the player looks again, minutes late.
 * Remounting shows the current screen straight away instead. A screen that
 * didn't change while hidden keeps its key, so it stays mounted (the dubbing
 * desk relies on this).
 */
function useFreshPresenceOnReturn(screenKey: string): number {
  const [epoch, setEpoch] = useState(0)
  const keyWhenHidden = useRef<string | null>(null)
  const latestKey = useRef(screenKey)
  useEffect(() => {
    latestKey.current = screenKey
  }, [screenKey])
  useEffect(() => {
    if (!pageVisible()) keyWhenHidden.current ??= latestKey.current
    const onVisibility = () => {
      if (!pageVisible()) {
        keyWhenHidden.current = latestKey.current
        return
      }
      const changed = keyWhenHidden.current !== null && keyWhenHidden.current !== latestKey.current
      keyWhenHidden.current = null
      if (changed) setEpoch((n) => n + 1)
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])
  return epoch
}

/** Two red velvet halves and a valance. `amount` 0 is open, 1 is closed. */
export function Curtains({ amount }: { amount: number }) {
  const x = (1 - amount) * 102
  return (
    <div className="dt-curtains" aria-hidden="true">
      <div className="dt-curtain dt-curtain--left" style={{ transform: `translateX(-${x}%)` }} />
      <div className="dt-curtain dt-curtain--right" style={{ transform: `translateX(${x}%)` }} />
      <div className="dt-valance" style={{ transform: `translateY(${-100 + Math.min(1, amount * 3) * 100}%)` }} />
    </div>
  )
}

/** A dark panel with a mint leading edge, sweeping in from the left and out to the right. */
export function Wipe({ amount, opening }: { amount: number; opening: boolean }) {
  const x = opening ? (1 - amount) * 115 : (amount - 1) * 115
  return (
    <div className="dt-wipe" aria-hidden="true">
      <div className="dt-wipe-panel" style={{ transform: `translateX(${x}%) skewX(-12deg)` }} />
    </div>
  )
}
