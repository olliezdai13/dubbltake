import { dubbingProgress, isDubber, rolesOf, type DubbingProgress, type GameState } from "@dubbltake/shared"
import { Avatar, Icon, TimerBar } from "../ui"
import type { ScreenProps } from "./screen-props"
import { useCountdown } from "./use-countdown"
import "./dubbing.css"

/**
 * Waiting room: every dubber's progress until dubbing ends. Spectators wait
 * here from the start, and dubbers once they've finished (that's final). The
 * splash in front of it is the frame's (room/PhaseScreen.tsx).
 */
export function WaitingRoom({ state, ownId, hostNow }: ScreenProps) {
  const { startsAt, endsAt } = state.phaseTiming
  const countdown = useCountdown(endsAt ?? 0, hostNow)
  // No deadline (Solo with no time limit), so time never runs out.
  const secondsLeft = endsAt === null ? Infinity : countdown
  const progress = dubbingProgress(state)
  const own = progress.find((p) => p.player.id === ownId)
  const spectating = ownId !== null && !isDubber(state, ownId)
  const allIn = own !== undefined && own.sent >= own.lines
  const finished = progress.filter((p) => p.done).length
  const spectators = state.players.filter((p) => state.spectators.includes(p.id))

  return (
    <div className="dt-wait">
      <header className="dt-wait-head">
        <h2 className="dt-wait-title">{secondsLeft > 0 ? "Waiting for other players" : "That's time!"}</h2>
        <p className="dt-wait-sub">
          {secondsLeft > 0
            ? `${finished} of ${progress.length} ${progress.length === 1 ? "dubber" : "dubbers"} done`
            : "Collecting the last takes..."}
        </p>
      </header>

      {allIn && (
        <div className="dt-wait-own">
          <span>
            <Icon name="check" size={18} /> All your lines are in.
          </span>
        </div>
      )}
      {spectating && <p className="dt-wait-own dt-wait-own--spectate">You're spectating this one. Watch the cast's progress, then vote on the dub.</p>}

      <ul className="dt-wait-grid">
        {progress.map((p) => (
          <DubberCard key={p.player.id} progress={p} state={state} you={p.player.id === ownId} />
        ))}
      </ul>

      {spectators.length > 0 && (
        <div className="dt-wait-spectators">
          <span className="dt-wait-spectators-label">Spectating</span>
          {spectators.map((p) => (
            <span key={p.id} className="dt-wait-spectator" title={p.name}>
              <Avatar avatar={p.avatar} seed={p.id} size="sm" dimmed={!p.connected} />
              <span>{p.name}</span>
            </span>
          ))}
        </div>
      )}

      {endsAt !== null && (
        <div className="dt-wait-timer">
          <TimerBar endsAt={endsAt} durationMs={Math.max(1, endsAt - startsAt)} hostNow={hostNow} label="Time left" urgentAt={10} />
        </div>
      )}
    </div>
  )
}

/** One dubber: who they are, who they play, and a pip per line. */
function DubberCard({ progress, state, you }: { progress: DubbingProgress; state: GameState; you: boolean }) {
  const { player, sent, lines, done } = progress
  const roles = rolesOf(state, player.id)
  const label = !player.connected ? "Disconnected" : done ? "Done" : "Dubbing"
  return (
    <li className={`dt-wait-card${done ? " is-done" : ""}${player.connected ? "" : " is-away"}${you ? " is-you" : ""}`}>
      <Avatar
        avatar={player.avatar}
        seed={player.id}
        size="lg"
        dimmed={!player.connected}
        status={done ? <Icon name="check" size={14} /> : undefined}
      />
      <div className="dt-wait-card-body">
        <div className="dt-wait-card-name">
          <span>{player.name}</span>
          {you && <span className="dt-tag">You</span>}
          <span className={`dt-wait-card-state is-${label.toLowerCase()}`}>{label}</span>
        </div>
        <div className="dt-wait-card-roles">
          {roles.map((r) => (
            <span key={r.id} className="dt-desk-role dt-desk-role--sm">
              {r.name}
            </span>
          ))}
        </div>
        <div className="dt-wait-pips" aria-label={`${sent} of ${lines} lines sent`}>
          {Array.from({ length: lines }, (_, i) => (
            <span key={i} className={`dt-wait-pip${i < sent ? " is-sent" : ""}`} />
          ))}
          <span className="dt-wait-count">
            {sent}/{lines}
          </span>
        </div>
      </div>
    </li>
  )
}
