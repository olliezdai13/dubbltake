import { isSolo, readyCount } from "@dubbltake/shared"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import { useMemo } from "react"
import { DubList } from "../download/DubList"
import { useClientView } from "../networking/use-game"
import { playSfx } from "../sfx"
import { Avatar, Button, Icon, POP_SPRING, useCrossings, useHostTime } from "../ui"
import { countedScores, countProgress, FINAL_BEATS, FINAL_COUNT_DELAY_MS, finalStage, rankBy, tickMarks, topScorers, winnersOf } from "./results-timeline"
import { playerLook, TROPHIES } from "./results-data"
import { BoardRow } from "./results-ui"
import "./results.css"
import type { ScreenProps } from "./screen-props"

/** The marquee's move up to the top takes about this long, so the board waits for it. */
const MARQUEE_MOVE_MS = 450

/**
 * The end of the game: a drumroll, then the winner(s) in marquee lettering with
 * a fanfare, who then move up to the top of the stage as the board's scores
 * count up. Trophies sit in the board's rows. Everyone goes back to the lobby
 * when the timer ends, once every connected player is ready, or when the host
 * sends them from the settings cog. Every round's dub can be downloaded, here
 * or from the lobby until the next game starts.
 */
export function FinalResults(props: ScreenProps) {
  return isSolo(props.state.settings.mode) ? <SoloWrap {...props} /> : <Podium {...props} />
}

function Podium({ client, state, ownId, submit, hostNow }: ScreenProps) {
  const { dubs } = useClientView(client)
  const final = state.final!
  const { startsAt, endsAt } = state.phaseTiming
  const countStart = FINAL_COUNT_DELAY_MS + MARQUEE_MOVE_MS
  const now = useHostTime(hostNow, startsAt + countStart + FINAL_BEATS.countMs + 100)
  const since = now - startsAt
  const stage = finalStage(since)

  const order = useMemo(() => state.players.map((p) => p.id), [state.players])
  const winners = useMemo(() => winnersOf(state.scores, order), [state.scores, order])
  const progress = countProgress(since, countStart, FINAL_BEATS.countMs)
  const rows = rankBy(countedScores({}, state.scores, progress), rankBy(state.scores, order).map((r) => r.playerId))
  const top = topScorers(rows)

  const beats = useMemo(() => [startsAt, startsAt + FINAL_BEATS.drumrollMs], [startsAt])
  useCrossings(now, beats, (i) => playSfx(i === 0 ? "drumroll" : "fanfare"))
  const ticks = useMemo(() => tickMarks(startsAt, countStart, FINAL_BEATS.countMs, FINAL_BEATS.ticks), [startsAt, countStart])
  useCrossings(now, ticks, () => playSfx("score-tick", { volume: 0.5 }))

  const { ready, of } = readyCount(state)
  const ownReady = ownId !== null && final.ready.includes(ownId)
  const onBoard = stage === "board"

  return (
    <div className={`fr fr--${stage}`}>
      <LayoutGroup>
        <AnimatePresence mode="popLayout">
          {stage === "drumroll" && (
            <motion.div key="drumroll" className="fr-drumroll" exit={{ opacity: 0, scale: 0.8 }} transition={{ duration: 0.2 }}>
              <span className="fr-drum" aria-hidden="true">
                🥁
              </span>
              <span className="fr-drumroll-text">And the winner is...</span>
            </motion.div>
          )}
        </AnimatePresence>

        {stage !== "drumroll" && (
          <motion.div
            layout
            className={`fr-marquee-slot${onBoard ? " is-up" : ""}`}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
          >
            <motion.div
              layout
              className="fr-marquee"
              initial={{ scale: 0.2, opacity: 0, rotate: -6 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={POP_SPRING}
            >
              <span className="fr-bulbs" aria-hidden="true" />
              <span className="fr-marquee-kicker">{winners.length > 1 ? "It's a tie!" : winners.length === 1 ? "Winner" : "Nobody scored"}</span>
              <span className="fr-marquee-names">
                {winners.length === 0 ? (
                  <span className="fr-marquee-name">Everyone wins!</span>
                ) : (
                  winners.map((id) => {
                    const look = playerLook(state, id)
                    return (
                      <motion.span layout key={id} className="fr-marquee-winner">
                        <Avatar avatar={look.avatar} seed={id} size={onBoard ? "md" : "xl"} />
                        <span className="fr-marquee-name">{look.name}</span>
                      </motion.span>
                    )
                  })
                )}
              </span>
            </motion.div>
          </motion.div>
        )}

        {onBoard && (
          <motion.div
            className="fr-body"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: MARQUEE_MOVE_MS / 1000, duration: 0.3 }}
          >
            <ol className="rs-board fr-board">
              {rows.map((row) => {
                const trophies = final.trophies.filter((t) => t.playerId === row.playerId)
                return (
                  <BoardRow
                    key={row.playerId}
                    state={state}
                    playerId={row.playerId}
                    ownId={ownId}
                    rank={row.rank}
                    score={row.score}
                    top={top.has(row.playerId)}
                    badges={trophies.map((t) => (
                      <span key={t.kind} className="rs-trophy" title={TROPHIES[t.kind].name}>
                        <Icon name="star" size={18} />
                        <span className="rs-trophy-label">{TROPHIES[t.kind].name}</span>
                      </span>
                    ))}
                    extra={final.ready.includes(row.playerId) ? <span className="rs-ready">Ready</span> : undefined}
                  />
                )
              })}
            </ol>

            <aside className="fr-side">
              <div className="fr-return">
                <ReturnTimer endsAt={endsAt} hostNow={hostNow} />
                <span className="fr-return-ready">
                  {ready} of {of} ready
                </span>
                <Button
                  variant={ownReady ? "ghost" : "mint"}
                  size="lg"
                  icon={ownReady ? "check" : undefined}
                  onClick={() => submit({ type: "SET_READY", ready: !ownReady })}
                >
                  {ownReady ? "Ready!" : "I'm ready"}
                </Button>
              </div>

              <div className="fr-dubs">
                <h3 className="fr-dubs-title">Keep the dubs</h3>
                <p className="fr-dubs-note">Last game&apos;s dubs are kept until the next game starts.</p>
                <DubList dubs={dubs} getTake={client.getTake} />
              </div>
            </aside>
          </motion.div>
        )}
      </LayoutGroup>
    </div>
  )
}

/**
 * Solo's ending: nobody to beat, so no drumroll, board or trophies. The
 * player's name goes up in lights with a fanfare, over their dubs to
 * download and a button back to the lobby.
 */
function SoloWrap({ client, state, ownId, submit, hostNow }: ScreenProps) {
  const { dubs } = useClientView(client)
  const { startsAt, endsAt } = state.phaseTiming
  const now = useHostTime(hostNow, startsAt + 100)
  const beats = useMemo(() => [startsAt], [startsAt])
  useCrossings(now, beats, () => playSfx("fanfare"))
  const player = ownId ?? state.players[0]?.id
  const look = player ? playerLook(state, player) : null

  return (
    <div className="fr fr--solo">
      <div className="fr-marquee-slot is-up">
        <motion.div
          className="fr-marquee"
          initial={{ scale: 0.2, opacity: 0, rotate: -6 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={POP_SPRING}
        >
          <span className="fr-bulbs" aria-hidden="true" />
          <span className="fr-marquee-kicker">That&apos;s a wrap!</span>
          {look && player && (
            <span className="fr-marquee-names">
              <span className="fr-marquee-winner">
                <Avatar avatar={look.avatar} seed={player} size="md" />
                <span className="fr-marquee-name">{look.name}</span>
              </span>
            </span>
          )}
        </motion.div>
      </div>

      <motion.div className="fr-body" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.3 }}>
        <div className="fr-dubs">
          <h3 className="fr-dubs-title">Your dubs</h3>
          <p className="fr-dubs-note">Kept until your next game starts. Download one to share it.</p>
          <DubList dubs={dubs} getTake={client.getTake} />
        </div>
        <aside className="fr-side">
          <div className="fr-return">
            <ReturnTimer endsAt={endsAt} hostNow={hostNow} />
            <Button variant="mint" size="lg" icon="play" onClick={() => submit({ type: "SET_READY", ready: true })}>
              Back to lobby
            </Button>
          </div>
        </aside>
      </motion.div>
    </div>
  )
}

/** "Returning to lobby in: N", big. Its own component, so only it re-renders every frame. */
function ReturnTimer({ endsAt, hostNow }: { endsAt: number | null; hostNow: () => number }) {
  const now = useHostTime(hostNow, (endsAt ?? 0) + 100)
  const secondsLeft = endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000))
  return (
    <span className="fr-return-timer" role="timer" aria-label={`Returning to lobby in ${secondsLeft} seconds`}>
      <span className="fr-return-label">Returning to lobby in</span>
      <span className={`fr-return-num${secondsLeft <= 5 ? " is-urgent" : ""}`}>{secondsLeft}</span>
    </span>
  )
}
