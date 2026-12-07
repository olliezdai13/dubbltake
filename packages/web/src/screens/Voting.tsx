import { canVoteFor, roundVoteProgress } from "@dubbltake/shared"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef } from "react"
import { playSfx } from "../sfx"
import { Avatar, Card, POP_SPRING } from "../ui"
import { playerLook } from "./results-data"
import { StageHeading } from "./results-ui"
import "./results.css"
import type { ScreenProps } from "./screen-props"

/**
 * Voting for the round's best player. One card per dubber; a player votes for
 * anyone but themselves by clicking their card. It can be changed until the
 * vote ends; a player who hasn't voted when time runs out skips. Votes land on
 * the cards live, as voters' avatars, with a sound.
 */
export function Voting({ state, ownId, submit, hostNow }: ScreenProps) {
  const vote = state.vote!
  const { voters, voted } = roundVoteProgress(state)
  const isVoter = ownId !== null && voters.includes(ownId)
  const ownBallot = ownId !== null && ownId in vote.ballots ? vote.ballots[ownId] : undefined
  const castVote = (candidateId: string) => submit({ type: "CAST_ROUND_VOTE", candidateId })
  const votersFor = (candidateId: string) => Object.keys(vote.ballots).filter((voter) => vote.ballots[voter] === candidateId)
  useVoteLandSound(Object.values(vote.ballots).filter((b) => b !== null).length)

  return (
    <div className="vt">
      <StageHeading
        title="Vote for the best dub"
        state={state}
        hostNow={hostNow}
      />

      <div className="vt-grid" style={{ ["--cols" as string]: Math.min(4, Math.max(2, vote.candidates.length)) }}>
        {vote.candidates.map((candidate) => {
          const look = playerLook(state, candidate.id)
          const yours = ownId !== null && !canVoteFor(ownId, candidate)
          const chosen = ownBallot === candidate.id
          const canPick = isVoter && !yours
          const landed = votersFor(candidate.id)
          return (
            <Card
              key={candidate.id}
              tone="paper"
              selected={chosen}
              interactive={canPick}
              className={["vt-card", yours && "is-yours"].filter(Boolean).join(" ")}
              role={canPick ? "button" : undefined}
              tabIndex={canPick ? 0 : undefined}
              aria-pressed={canPick ? chosen : undefined}
              aria-label={canPick ? `Vote for ${look.name}` : undefined}
              onClick={canPick ? () => castVote(candidate.id) : undefined}
              onKeyDown={
                canPick
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        castVote(candidate.id)
                      }
                    }
                  : undefined
              }
            >
              {chosen && <span className="vt-pick">Your vote</span>}
              {yours && <span className="vt-pick is-you">You</span>}
              <Avatar avatar={look.avatar} seed={candidate.id} size="xl" dimmed={!look.connected} />
              <span className="vt-name">{candidate.title}</span>
              <span className="vt-roles">
                {candidate.credit.split(", ").map((role) => (
                  <span key={role} className="rs-tag">
                    {role}
                  </span>
                ))}
              </span>
              <span className="vt-landed" aria-label={`${landed.length} ${landed.length === 1 ? "vote" : "votes"}`}>
                <AnimatePresence>
                  {landed.map((voter) => {
                    const v = playerLook(state, voter)
                    return (
                      <motion.span
                        key={voter}
                        className="vt-chip"
                        initial={{ y: -46, scale: 0.4, opacity: 0, rotate: -20 }}
                        animate={{ y: 0, scale: 1, opacity: 1, rotate: 0 }}
                        exit={{ scale: 0, opacity: 0 }}
                        transition={POP_SPRING}
                        title={v.name}
                      >
                        <Avatar avatar={v.avatar} seed={voter} size="sm" />
                      </motion.span>
                    )
                  })}
                </AnimatePresence>
              </span>
            </Card>
          )
        })}
      </div>

      <footer className="vt-foot">
        <span className="vt-progress">
          <strong>{voted.length}</strong> of {voters.length} voted
        </span>
      </footer>
    </div>
  )
}

/** The vote-land sound each time another vote lands, but not for the ones already in when the screen opens. */
function useVoteLandSound(votes: number) {
  const seen = useRef(votes)
  useEffect(() => {
    if (votes > seen.current) playSfx("vote-land")
    seen.current = votes
  }, [votes])
}
