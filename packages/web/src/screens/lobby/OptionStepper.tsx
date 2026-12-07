import { useRef, type KeyboardEvent } from "react"
import { playSfx } from "../../sfx/sfx"
import { Icon } from "../../ui"

export interface StepperOption<T extends string> {
  value: T
  label: string
}

export interface OptionStepperProps<T extends string> {
  /** Names the setting for screen readers. */
  label: string
  /** In order, e.g. Short, Normal, Long. */
  options: readonly StepperOption<T>[]
  value: T
  /** The setting's default: its pip is outlined, and "Default" shows under the pips while it's chosen. */
  defaultValue?: T
  /** Null shows the choice without letting this player change it (everyone but the host). */
  onChange: ((value: T) => void) | null
}

/**
 * A game-menu style picker: the value between a left and a right arrow,
 * with a pip per option under it so its place in the order is clear at a
 * glance. The arrows stop at the ends rather than wrapping, and the left
 * and right arrow keys step it too. Read-only players see the value and
 * pips with no arrows.
 */
export function OptionStepper<T extends string>({ label, options, value, defaultValue, onChange }: OptionStepperProps<T>) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  // Which way the last step went, so the new value slides in from that side.
  const direction = useRef<"left" | "right">("right")
  const readOnly = onChange === null

  const step = (by: -1 | 1) => {
    const next = options[index + by]
    if (!onChange || !next) return
    direction.current = by < 0 ? "left" : "right"
    playSfx("clack")
    onChange(next.value)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") step(-1)
    else if (e.key === "ArrowRight") step(1)
    else return
    e.preventDefault()
  }

  return (
    <div className={`lb-step${readOnly ? " is-readonly" : ""}`} role="group" aria-label={label} onKeyDown={readOnly ? undefined : onKey}>
      {!readOnly && (
        <button type="button" className="lb-step-arrow" aria-label={`${label}: ${options[index - 1]?.label ?? "first"}`} disabled={index === 0} onClick={() => step(-1)}>
          <Icon name="previous" size={16} />
        </button>
      )}
      <span className="lb-step-value">
        <span key={value} className={`lb-step-label is-from-${direction.current}`} aria-live="polite">
          {options[index]?.label}
        </span>
        <span className="lb-step-pips" aria-hidden="true">
          {options.map((o, i) => (
            <span key={o.value} className={[i === index && "is-on", o.value === defaultValue && "is-default"].filter(Boolean).join(" ") || undefined} />
          ))}
        </span>
        {/* Always takes its line, so stepping on and off the default doesn't move the stepper. */}
        {defaultValue !== undefined && (
          <span className={`lb-step-default${value === defaultValue ? "" : " is-hidden"}`} aria-hidden={value !== defaultValue}>
            Default
          </span>
        )}
      </span>
      {!readOnly && (
        <button
          type="button"
          className="lb-step-arrow"
          aria-label={`${label}: ${options[index + 1]?.label ?? "last"}`}
          disabled={index === options.length - 1}
          onClick={() => step(1)}
        >
          <Icon name="next" size={16} />
        </button>
      )}
    </div>
  )
}
