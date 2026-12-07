import "./mic.css"

/**
 * The mic level meter (audio/level-meter.ts): a bar with a tick at the
 * middle, where a normal speaking voice should sit.
 */
export function LevelMeter({ value, label, playing = false }: { value: number; label: string; playing?: boolean }) {
  return (
    <span
      className={`dt-mic-meter${playing ? " is-playing" : ""}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      <span className="dt-mic-meter-fill" style={{ width: `${value * 100}%` }} />
      <span className="dt-mic-meter-mid" aria-hidden />
    </span>
  )
}
