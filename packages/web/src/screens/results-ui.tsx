/**
 * Pieces the Reveal, Voting and results screens share: a stage heading
 * with the phase's timer, and leaderboard rows.
 */

import { AnimatePresence, motion } from "motion/react"
import type { ReactNode } from "react"
import type { GameState, PlayerId } from "@dubbltake/shared"
import { Avatar, CHIP_SPRING, Icon, POP_SPRING, TimerRing, type HostClock } from "../ui"
import { playerLook } from "./results-data"
import "./results.css"

/** A big stage title, with the phase's countdown on the right when it has one. */
export function StageHeading({ title, state, hostNow }: { title: string; state: GameState; hostNow: HostClock }) {
  const { startsAt, endsAt } = state.phaseTiming
  return (
    <header className="rs-head">
      <h2 className="rs-title">{title}</h2>
      {endsAt !== null && <TimerRing endsAt={endsAt} durationMs={endsAt - startsAt} hostNow={hostNow} size={76} />}
    </header>
  )
}


export interface BoardRowProps {
  state: GameState
  playerId: PlayerId
  ownId: PlayerId | null
  rank: number
  score: number
  /** Shown beside the score, e.g. this round's points. */
  extra?: ReactNode
  /** Badges on the name's line, e.g. trophies. They shrink to their icon before the name truncates. */
  badges?: ReactNode
  /** On top of the board (see topScorers in results-timeline.ts): butter, with a crown on the rank. */
  top?: boolean
}

/**
 * One leaderboard row. Animates to its new place when the order changes.
 * Your own row is marked only by "(you)" after your name. The row lays out
 * by the board's width (results.css), so it fits however narrow the stage.
 */
export function BoardRow({ state, playerId, ownId, rank, score, extra, badges, top }: BoardRowProps) {
  const look = playerLook(state, playerId)
  return (
    <motion.li
      layout="position"
      transition={CHIP_SPRING}
      className={["rs-row", top && "is-top"].filter(Boolean).join(" ")}
    >
      <span className="rs-rank">
        {rank}
        <AnimatePresence>
          {top && (
            <motion.span
              className="rs-crown"
              aria-label="On top"
              initial={{ scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: -12 }}
              exit={{ scale: 0 }}
              transition={POP_SPRING}
            >
              <Icon name="crown" size={18} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      {/*
        The avatar, name and badges are one unit. Wide, they share a line:
        badges shrink to their icon, then the name truncates. Narrow, the
        badges and extra drop to a second line beside the avatar.
      */}
      <span className="rs-who">
        <Avatar avatar={look.avatar} seed={playerId} size="md" dimmed={!look.connected} />
        <span className="rs-name" title={look.name}>
          <span className="rs-name-text">{look.name}</span>
          {playerId === ownId && <span className="rs-you"> (you)</span>}
        </span>
        <span className="rs-badges">{badges}</span>
      </span>
      {/* Always there, so the score keeps its column. */}
      <span className="rs-extra-slot">{extra}</span>
      <span className="rs-score">{score}</span>
    </motion.li>
  )
}
