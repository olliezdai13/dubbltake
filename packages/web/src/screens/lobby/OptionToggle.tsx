import { useId, useRef, type KeyboardEvent, type ReactNode } from "react"
import { playSfx } from "../../sfx/sfx"

export interface ToggleOption<T extends string> {
  value: T
  label: string
  /** Shown before the label, so the choice reads at a glance. */
  icon?: ReactNode
  /** What the choice means in a few words: under the toggle while it's picked, and on hover. */
  hint?: string
}

export interface OptionToggleProps<T extends string> {
  /** Names the setting for screen readers. */
  label: string
  /** Every choice, all shown side by side, e.g. Timed and Untimed. */
  options: readonly ToggleOption<T>[]
  value: T
  /** Null shows the choice without letting this player change it (everyone but the host). */
  onChange: ((value: T) => void) | null
}

/**
 * A segmented toggle: every choice is on screen at once in one pill, each
 * with an icon, and the picked one is filled, so there's nothing to guess
 * about what's next. Under it, the picked choice says what it means; the
 * others say so on hover. Click a choice to pick it; the left and right
 * arrow keys move between them, as in any radio group. Read-only players see
 * the same pill and hint without the buttons responding.
 */
export function OptionToggle<T extends string>({ label, options, value, onChange }: OptionToggleProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const hintId = useId()
  const readOnly = onChange === null
  const index = options.findIndex((o) => o.value === value)
  const hint = options[index]?.hint

  const pick = (next: T) => {
    if (!onChange || next === value) return
    playSfx("clack")
    onChange(next)
  }
  const onKey = (e: KeyboardEvent, at: number) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    const to = at + (e.key === "ArrowRight" ? 1 : -1)
    const next = options[to]
    if (!next) return
    pick(next.value)
    buttons.current[to]?.focus()
  }

  return (
    <div className="lb-toggle-wrap">
      <div
        className={`lb-toggle${readOnly ? " is-readonly" : ""}`}
        role="radiogroup"
        aria-label={label}
        aria-readonly={readOnly}
        aria-describedby={hint ? hintId : undefined}
      >
        {options.map((o, i) => {
          const on = i === index
          return (
            <button
              key={o.value}
              ref={(el) => {
                buttons.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={on}
              // One stop in the tab order: the picked choice (or the first, if none is).
              tabIndex={readOnly ? -1 : on || (index === -1 && i === 0) ? 0 : -1}
              className={`lb-toggle-opt${on ? " is-on" : ""}`}
              title={o.hint}
              disabled={readOnly && !on}
              onClick={() => pick(o.value)}
              onKeyDown={readOnly ? undefined : (e) => onKey(e, i)}
            >
              {o.icon && <span className="lb-toggle-icon">{o.icon}</span>}
              {o.label}
            </button>
          )
        })}
      </div>
      {hint && (
        <span key={value} id={hintId} className="lb-toggle-hint" aria-live="polite">
          {hint}
        </span>
      )}
    </div>
  )
}
