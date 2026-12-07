import { useHostTime, type HostClock } from "./transitions/clock"

export interface TimerProps {
  /** Host clock, ms since epoch. */
  endsAt: number
  /** The full length, for how much of the ring is left. */
  durationMs: number
  hostNow: HostClock
  /** Seconds left at which it turns red and pulses. */
  urgentAt?: number
}

function useTimeLeft({ endsAt, durationMs, hostNow }: TimerProps) {
  const now = useHostTime(hostNow, endsAt + 100)
  const leftMs = Math.max(0, endsAt - now)
  return { leftMs, seconds: Math.ceil(leftMs / 1000), fraction: durationMs > 0 ? Math.min(1, leftMs / durationMs) : 0 }
}

/** A countdown ring with the seconds in the middle. Mint, turning red near the end. */
export function TimerRing(props: TimerProps & { size?: number }) {
  const { seconds, fraction } = useTimeLeft(props)
  const size = props.size ?? 72
  const r = 15
  const c = 2 * Math.PI * r
  const urgent = seconds <= (props.urgentAt ?? 5) && seconds > 0
  return (
    <div
      className={`dt-timer-ring${urgent ? " is-urgent" : ""}`}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={`${seconds} seconds left`}
    >
      <svg viewBox="0 0 36 36" width={size} height={size}>
        <circle cx="18" cy="18" r={r} className="dt-timer-ring-track" />
        <circle
          cx="18"
          cy="18"
          r={r}
          className="dt-timer-ring-fill"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - fraction)}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <span key={urgent ? seconds : "calm"} className="dt-timer-ring-num">
        {seconds}
      </span>
    </div>
  )
}

/** A horizontal countdown bar, for screens where a ring would crowd the content. */
export function TimerBar(props: TimerProps & { label?: string }) {
  const { seconds, fraction } = useTimeLeft(props)
  const urgent = seconds <= (props.urgentAt ?? 5) && seconds > 0
  return (
    <div className={`dt-timer-bar${urgent ? " is-urgent" : ""}`} role="timer" aria-label={`${seconds} seconds left`}>
      <div className="dt-timer-bar-track">
        <div className="dt-timer-bar-fill" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <span className="dt-timer-bar-num">
        {props.label && <span className="dt-timer-bar-label">{props.label}</span>}
        {seconds}s
      </span>
    </div>
  )
}

/** The red recording light. Shown whenever the mic is live. */
export function RecordingLight({ on, label = "REC" }: { on: boolean; label?: string }) {
  return (
    <span className={`dt-rec${on ? " is-on" : ""}`} role="status" aria-label={on ? "Recording" : "Not recording"}>
      <span className="dt-rec-dot" />
      <span className="dt-rec-label">{label}</span>
    </span>
  )
}
