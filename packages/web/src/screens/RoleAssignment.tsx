import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import {
  currentScene,
  playersYetToVote,
  randomCastTimeline,
  type DubbableRole,
  type GameState,
  type Player,
  type RoleBallot,
} from "@dubbltake/shared"
import { playSfx } from "../sfx/sfx"
import { Avatar, Button, CHIP_SPRING, Icon, TimerRing, useHostTime } from "../ui"
import { dealtCount, dealTimes, joinNames, settledSeats, voteCount, votersByRole } from "./role-assignment-model"
import type { ScreenProps } from "./screen-props"
import "./watch-roles.css"

/**
 * Role assignment. With voting, every tick goes to the host straight away, so
 * everyone sees who wants what; locking in counts towards ending the vote
 * early, and whatever is ticked when it ends counts either way. Every role goes
 * to someone, and spectators are decided after the vote. Once it closes, the
 * cast shows for a moment: winners stay on their cards, other voters leave, and
 * roles nobody won get their player dropped in. With random assignment, this
 * only shows who got what, one role at a time. Either way, the phase ends on a
 * splash telling each player what they got (room/phase-splash.ts).
 */
export function RoleAssignment(props: ScreenProps) {
  return props.state.roleVote ? <RoleVote {...props} /> : <RandomDeal {...props} />
}

// --- Voting ---

function RoleVote({ state, ownId, submit, hostNow }: ScreenProps) {
  const roles = currentScene(state)!.roles
  const vote = state.roleVote!
  // This player's own ballot is kept here and sent on every change, so the
  // cards don't wait on the host's echo. It starts from the host's copy,
  // which is how a re-joining player gets their ballot back.
  const [ownBallot, setOwnBallot] = useState<RoleBallot | undefined>(() => (ownId ? vote.ballots[ownId] : undefined))
  const ballots = ownId && ownBallot ? { ...vote.ballots, [ownId]: ownBallot } : vote.ballots
  const voters = votersByRole(roles, ballots, state.players)
  const picks = new Set(ownBallot?.roleIds)
  const done = ownBallot?.done === true
  const waitingOn = playersYetToVote(state)
  const { startsAt, endsAt } = state.phaseTiming
  const closed = vote.closed
  const seats = closed ? settledSeats(roles, ballots, state.cast) : null
  useVoteLandSound(voteCount(voters))
  useCastInSound(closed)

  function send(ballot: RoleBallot) {
    setOwnBallot(ballot)
    submit({ type: "CAST_VOTE", ballot })
  }

  /** Changing a pick means they're choosing again, so it clears the lock. */
  function toggle(roleId: string) {
    const next = new Set(picks)
    if (next.has(roleId)) next.delete(roleId)
    else next.add(roleId)
    // Scene order, so the same picks always make the same ballot.
    send({
      roleIds: roles.filter((r) => next.has(r.id)).map((r) => r.id),
      done: false,
    })
  }

  return (
    <div className="ra">
      <header className="ra-head">
        <div>
          <h2 className="ra-title">Pick your roles</h2>
          <p className="ra-sub">Roles with no votes or ties will go out automatically.</p>
        </div>
        {!closed && endsAt !== null && <TimerRing endsAt={endsAt} durationMs={endsAt - startsAt} hostNow={hostNow} />}
      </header>

      <LayoutGroup>
        <div {...gridLayout(roles.length)} role="group" aria-label="Roles">
          {roles.map((role) => {
            if (seats) {
              const seat = seats.get(role.id)
              const holder = playerById(state, seat?.playerId)
              return (
                <RoleCard key={role.id} role={role} players={holder ? [holder] : []} ownId={ownId} dealt={seat?.voted === false} />
              )
            }
            return (
              <RoleCard
                key={role.id}
                role={role}
                players={(voters.get(role.id) ?? []).map((id) => playerById(state, id)).filter((p) => p !== undefined)}
                ownId={ownId}
                picked={picks.has(role.id)}
                onToggle={() => toggle(role.id)}
              />
            )
          })}
        </div>
      </LayoutGroup>

      {!closed && (
        <footer className="ra-foot">
          <Button
            variant={done ? "butter" : "mint"}
            size="lg"
            icon="check"
            aria-pressed={done}
            onClick={() => send({ roleIds: ownBallot?.roleIds ?? [], done: !done })}
          >
            {done ? "Locked in" : "Lock in"}
          </Button>
          <p className="ra-waiting" role="status">
            {done && waitingOn.length > 0 && <>Tap again to change. </>}
            {waitingOn.length > 0
              ? `Waiting for ${joinNames(waitingOn.map((p) => (p.id === ownId ? "you" : p.name)))}`
              : "Everyone's locked in!"}
          </p>
        </footer>
      )}
    </div>
  )
}

interface RoleCardProps {
  role: DubbableRole
  /** Who's on this card: voters while voting, or its player once roles are cast. */
  players: readonly Player[]
  ownId: string | null
  picked?: boolean
  /** Voting only. */
  onToggle?: () => void
  /** Random only: the seat before the role is dealt. */
  pending?: boolean
  /** The card's player was dealt it (at random, or after a vote nobody won it in), so they drop in. */
  dealt?: boolean
  /** Random only: shared with the player's avatar in the pool, so it drifts from there into the card. */
  seatLayoutId?: string
}

function RoleCard({
  role,
  players,
  ownId,
  picked = false,
  onToggle,
  pending = false,
  dealt = false,
  seatLayoutId,
}: RoleCardProps) {
  const lines = role.clipIds.length
  const interactive = onToggle !== undefined
  const onKey = (e: KeyboardEvent) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault()
      onToggle?.()
    }
  }
  const classes = [
    "dt-card",
    "ra-card",
    picked && "is-selected",
    interactive && "is-interactive",
    dealt && "is-dealt",
    players.some((p) => p.id === ownId) && !interactive && "is-mine",
  ]
  return (
    <div
      className={classes.filter(Boolean).join(" ")}
      role={interactive ? "checkbox" : undefined}
      aria-checked={interactive ? picked : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onToggle}
      onKeyDown={interactive ? onKey : undefined}
    >
      <div className="ra-card-top">
        <span className="ra-card-name" title={role.name}>
          {role.name}
        </span>
        <AnimatePresence>
          {picked && (
            <motion.span
              className="ra-card-check"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              transition={CHIP_SPRING}
            >
              <Icon name="check" size={18} />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <span className="ra-card-lines">
        {lines} {lines === 1 ? "line" : "lines"}
      </span>
      <div className={`ra-card-seats${players.length > CROWDED_SEATS ? " is-crowded" : ""}`}>
        <AnimatePresence mode="popLayout" initial={false}>
          {players.map((p) => (
            <motion.span
              key={p.id}
              layout={!dealt}
              layoutId={seatLayoutId}
              className="ra-seat"
              initial={
                seatLayoutId ? false : dealt ? { y: -60, opacity: 0, scale: 0.6, rotate: -10 } : { y: 14, opacity: 0, scale: 0.4 }
              }
              animate={{ y: 0, opacity: 1, scale: 1, rotate: 0 }}
              exit={{ y: 10, opacity: 0, scale: 0.4 }}
              transition={dealt ? DRIFT : CHIP_SPRING}
              title={p.name}
            >
              <Avatar avatar={p.avatar} seed={p.id} size="md" dimmed={!p.connected} />
              <span className="ra-seat-name">{p.id === ownId ? "You" : p.name}</span>
            </motion.span>
          ))}
        </AnimatePresence>
        {pending && (
          <span className="ra-seat-empty" aria-hidden="true">
            ?
          </span>
        )}
        {!pending && players.length === 0 && <span className="ra-card-empty">Up for grabs</span>}
      </div>
    </div>
  )
}

// --- Random ---

/** A slow, floaty arc for avatars drifting into their roles: no bounce. */
const DRIFT = {
  type: "spring",
  stiffness: 120,
  damping: 20,
  mass: 0.9,
} as const

/**
 * Random assignment: the roles were dealt when the phase began, so this
 * reveals them one at a time on the host's clock (every browser agrees on
 * which role is showing). The splash that tells the player what they got
 * comes a beat after the last one (room/phase-splash.ts).
 */
function RandomDeal({ state, ownId, hostNow }: ScreenProps) {
  const roles = currentScene(state)!.roles
  const times = useMemo(
    () => dealTimes(roles.length, state.phaseTiming.startsAt, randomCastTimeline(roles.length).perRoleMs),
    [roles.length, state.phaseTiming.startsAt],
  )
  const allDealtAt = times.length > 0 ? times[times.length - 1] : state.phaseTiming.startsAt
  const now = useHostTime(hostNow, allDealtAt + 200)
  const dealt = dealtCount(times, now)
  const finished = dealt === roles.length
  useDealSound(dealt)

  const holderOf = (roleId: string) => state.cast.find((c) => c.roleId === roleId)?.playerId
  const dealtIds = new Set(roles.slice(0, dealt).map((r) => holderOf(r.id)))
  // Everyone in the round, waiting to be dealt in. Whoever's left at the end spectates.
  const pool = state.players.filter((p) => !dealtIds.has(p.id) && (p.connected || state.spectators.includes(p.id)))

  return (
    <div className="ra">
      <header className="ra-head">
        <div>
          <h2 className="ra-title">Dealing roles...</h2>
          <p className="ra-sub">Roles are dealt at random this game.</p>
        </div>
      </header>

      <LayoutGroup>
        {(!finished || pool.length > 0) && (
          <div className={`ra-pool${finished ? " is-done" : ""}`}>
            <span className="ra-pool-label">{finished ? "Spectating" : "Up next"}</span>
            <span className="ra-pool-avatars">
              <AnimatePresence initial={false}>
                {pool.map((p) => (
                  <motion.span
                    key={p.id}
                    layoutId={`ra-deal-${p.id}`}
                    layout
                    exit={{ opacity: 0 }}
                    transition={DRIFT}
                    title={p.name}
                  >
                    <Avatar avatar={p.avatar} seed={p.id} size="md" dimmed={finished} />
                  </motion.span>
                ))}
              </AnimatePresence>
            </span>
          </div>
        )}

        <div {...gridLayout(roles.length)}>
          {roles.map((role, i) => {
            const holder = i < dealt ? playerById(state, holderOf(role.id)) : undefined
            // A player's first role takes their avatar from the pool; later ones drift in on their own.
            const first = holder !== undefined && roles.findIndex((r) => holderOf(r.id) === holder.id) === i
            return (
              <RoleCard
                key={role.id}
                role={role}
                players={holder ? [holder] : []}
                ownId={ownId}
                pending={!holder}
                dealt={holder !== undefined}
                seatLayoutId={first ? `ra-deal-${holder.id}` : undefined}
              />
            )
          })}
        </div>
      </LayoutGroup>
    </div>
  )
}

// --- Helpers ---

/**
 * The cards sit in two columns at every stage width (one for a lone role),
 * and scale down rather than stack, so the screen never scrolls. Past two
 * rows of cards, they go compact to fit four rows at 800px tall.
 */
function gridLayout(roleCount: number) {
  return {
    className: `ra-grid${roleCount > 4 ? " is-dense" : ""}`,
    style: { ["--ra-cols" as string]: Math.min(2, Math.max(1, roleCount)) },
  }
}

/** More players than this on a card, and their avatars overlap without names, so the card keeps its height. */
const CROWDED_SEATS = 3

function playerById(state: GameState, id: string | undefined): Player | undefined {
  return id === undefined ? undefined : state.players.find((p) => p.id === id)
}

/** Plays the vote sound when a vote lands on a card, not on the first render. */
function useVoteLandSound(count: number) {
  const prev = useRef(count)
  useEffect(() => {
    if (count > prev.current) playSfx("vote-land")
    prev.current = count
  }, [count])
}

/** Plays a whoosh as the vote closes and the cast settles, not when arriving on an already closed vote. */
function useCastInSound(closed: boolean) {
  const prev = useRef(closed)
  useEffect(() => {
    if (closed && !prev.current) playSfx("whoosh")
    prev.current = closed
  }, [closed])
}

/** Plays a whoosh as each role is dealt, not for roles already dealt on arrival. */
function useDealSound(dealt: number) {
  const prev = useRef(dealt)
  useEffect(() => {
    if (dealt > prev.current) playSfx("whoosh")
    prev.current = dealt
  }, [dealt])
}
