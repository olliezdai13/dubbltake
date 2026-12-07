import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import { useMemo } from "react"
import { playSfx } from "../sfx"
import { POP_SPRING, useCrossings, useHostTime } from "../ui"
import { countedScores, countProgress, rankBy, ROUND_COUNT, scoresBefore, tickMarks, topScorers } from "./results-timeline"
import { BoardRow, StageHeading } from "./results-ui"
import "./results.css"
import type { ScreenProps } from "./screen-props"

/**
 * Round results: the running leaderboard. It opens on the totals before this
 * round; then each player's points pop up and their total counts up, and rows
 * swap places as players overtake each other. All of it runs off the host
 * clock.
 */
export function RoundResults({ state, ownId, hostNow }: ScreenProps) {
  const record = state.rounds.at(-1)!
  const { startsAt } = state.phaseTiming
  const { delayMs, durationMs, ticks } = ROUND_COUNT
  const countEnd = startsAt + delayMs + durationMs
  const now = useHostTime(hostNow, countEnd + 100)
  const progress = countProgress(now - startsAt, delayMs, durationMs)

  const order = useMemo(() => state.players.map((p) => p.id), [state.players])
  const before = useMemo(() => scoresBefore(state.scores, record.points), [state.scores, record.points])
  // The old order breaks ties, so rows only move when someone overtakes.
  const tieOrder = useMemo(() => rankBy(before, order).map((r) => r.playerId), [before, order])
  const rows = rankBy(countedScores(before, state.scores, progress), tieOrder)
  // Whoever leads the board as it counts, so the top row lights as players overtake. Nobody while it's all 0.
  const top = topScorers(rows)

  const marks = useMemo(() => tickMarks(startsAt, delayMs, durationMs, ticks), [startsAt, delayMs, durationMs, ticks])
  useCrossings(now, marks, () => playSfx("score-tick", { volume: 0.6 }))
  const counting = now >= startsAt + delayMs

  return (
    <div className="rr">
      <StageHeading title={`Round ${state.roundIndex + 1} results`} state={state} hostNow={hostNow} />
      <LayoutGroup>
        <ol className="rs-board">
          {rows.map((row) => {
            const points = record.points[row.playerId]
            const spectated = record.spectators.includes(row.playerId)
            return (
              <BoardRow
                key={row.playerId}
                state={state}
                playerId={row.playerId}
                ownId={ownId}
                rank={row.rank}
                score={row.score}
                top={top.has(row.playerId)}
                extra={
                  <span className="rs-extra">
                    <AnimatePresence>
                      {counting && spectated && (
                        <motion.span className="rs-muted-tag" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                          spectated
                        </motion.span>
                      )}
                      {counting && points !== undefined && (
                        <motion.span
                          className={["rs-points", points === 0 && "is-zero"].filter(Boolean).join(" ")}
                          initial={{ scale: 0, opacity: 0, y: 8 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          transition={POP_SPRING}
                        >
                          +{points}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                }
              />
            )
          })}
        </ol>
      </LayoutGroup>
    </div>
  )
}
