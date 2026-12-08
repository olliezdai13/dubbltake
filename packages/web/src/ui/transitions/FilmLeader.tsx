import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef } from "react"
import { playSfx } from "../../sfx/sfx"
import { FILM_LEADER_SEC, leaderNumber, useCrossings, useHostTime, type HostClock } from "./clock"

export interface FilmLeaderProps {
  /** Host clock: the scene's first frame. The countdown ends exactly here. */
  startsAt: number
  hostNow: HostClock
  /** Shown above the numbers, e.g. "Round 2". */
  title?: string
  /** Counts down from this many seconds. */
  from?: number
  /**
   * Host clock: show the leader (holding on its first number) from here,
   * before the count starts. Behind a covering transition, pass the moment
   * the cover has closed (`enteredAt + CURTAIN_TIMING.closeMs`): the leader
   * is then up behind the closed curtains, so neither it nor the new screen
   * shows over the old one while they close.
   */
  showFrom?: number
}

/**
 * The film-leader "3, 2, 1" over the stage before a scene plays, with a 1 kHz
 * beep on each number and a projector rattle underneath. Counts during the last
 * `from` seconds before `startsAt`, or holds on its first number from
 * `showFrom`. Mount it for the whole lead-in.
 */
export function FilmLeader({ startsAt, hostNow, title, from = FILM_LEADER_SEC, showFrom }: FilmLeaderProps) {
  const now = useHostTime(hostNow, startsAt + 50)
  const begin = startsAt - from * 1000
  const counting = leaderNumber(now, startsAt, from)
  const holding = counting === null && showFrom !== undefined && now >= showFrom && now < begin
  const n = holding ? from : counting
  const secondFraction = counting === null ? 0 : 1 - (startsAt - now - (counting - 1) * 1000) / 1000

  const marks = Array.from({ length: from }, (_, i) => begin + i * 1000)
  const rattle = useRef<(() => void) | null>(null)
  useCrossings(now, marks, (i) => {
    playSfx("countdown-tick")
    if (i === 0) rattle.current = playSfx("projector-rattle", { volume: 0.6 })
  })
  useCrossings(now, [startsAt], () => {
    rattle.current?.()
    rattle.current = null
  })
  useEffect(() => () => rattle.current?.(), [])

  return (
    <AnimatePresence>
      {n !== null && (
        <motion.div
          className="dt-leader"
          aria-live="assertive"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.08, transition: { duration: 0.2 } }}
          transition={{ duration: 0.15 }}
        >
          {title && <div className="dt-leader-title">{title}</div>}
          <svg className="dt-leader-dial" viewBox="0 0 200 200" aria-hidden="true">
            <path d={wedge(secondFraction)} className="dt-leader-sweep" />
            <circle cx="100" cy="100" r="92" className="dt-leader-ring" />
            <circle cx="100" cy="100" r="74" className="dt-leader-ring" />
            <path d="M100 0v200M0 100h200" className="dt-leader-cross" />
          </svg>
          <motion.span
            key={n}
            className="dt-leader-num"
            initial={{ scale: 1.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 600, damping: 22 }}
          >
            {n}
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** A pie slice from 12 o'clock, clockwise, covering `f` of the circle. */
function wedge(f: number): string {
  const r = 140
  if (f <= 0) return ""
  if (f >= 1) return `M100 ${100 - r}A${r} ${r} 0 1 1 99.99 ${100 - r}Z`
  const a = f * 2 * Math.PI
  const x = 100 + r * Math.sin(a)
  const y = 100 - r * Math.cos(a)
  return `M100 100L100 ${100 - r}A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x} ${y}Z`
}
