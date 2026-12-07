import { LEAD_IN_MS } from "@dubbltake/shared"
import { AnimatePresence, motion } from "motion/react"
import type { ReactNode } from "react"
import { playSfx } from "../../sfx/sfx"
import { useCrossings, useHostTime, type HostClock } from "./clock"

export interface SplashProps {
  /** Host clock: when the splash starts, usually the phase's `enteredAt`. */
  enteredAt: number
  hostNow: HostClock
  /** How long it stays up. */
  durationMs?: number
  title: string
  subtitle?: string
  /** "wrap" has a clapperboard (for dubbers finishing), "spectate" a bucket of popcorn. */
  variant?: "wrap" | "spectate" | "plain"
  icon?: ReactNode
}

export const SPLASH_MS = LEAD_IN_MS.splash

/**
 * A big card that pops onto the stage for a moment, e.g. "That's a wrap!"
 * before the waiting room. Shows while the host clock is within
 * `[enteredAt, enteredAt + durationMs]`.
 */
export function Splash({ enteredAt, hostNow, durationMs = SPLASH_MS, title, subtitle, variant = "plain", icon }: SplashProps) {
  const until = enteredAt + durationMs
  const now = useHostTime(hostNow, until + 50)
  const visible = now >= enteredAt && now < until
  useCrossings(now, [enteredAt], () => playSfx("whoosh", { volume: 0.5 }))
  return (
    <AnimatePresence>
      {visible && (
        <motion.div className="dt-splash" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }}>
          <motion.div
            className={`dt-splash-card dt-splash-card--${variant}`}
            initial={{ scale: 0.4, rotate: -12 }}
            animate={{ scale: 1, rotate: -3 }}
            exit={{ scale: 0.7, rotate: 4, opacity: 0, transition: { duration: 0.16, ease: "easeIn" } }}
            transition={{ type: "spring", stiffness: 420, damping: 15 }}
          >
            {icon ?? (variant === "wrap" ? <Clapper /> : variant === "spectate" ? <span className="dt-splash-emoji">🍿</span> : null)}
            <div className="dt-splash-title">{title}</div>
            {subtitle && <div className="dt-splash-sub">{subtitle}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** A clapperboard, its top bar snapping shut. */
function Clapper() {
  return (
    <svg className="dt-clapper" viewBox="0 0 120 92" aria-hidden="true">
      <motion.g
        initial={{ rotate: -24 }}
        animate={{ rotate: 0 }}
        transition={{ delay: 0.25, type: "spring", stiffness: 900, damping: 18 }}
        style={{ originX: "6px", originY: "30px" }}
      >
        <rect x="4" y="12" width="112" height="18" rx="3" fill="#fff" stroke="#14101F" strokeWidth="4" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={`M${14 + i * 22} 14l12 0-10 14-12 0z`} fill="#14101F" />
        ))}
      </motion.g>
      <rect x="4" y="34" width="112" height="54" rx="5" fill="#14101F" />
      <path d="M16 52h88M16 70h52" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}
