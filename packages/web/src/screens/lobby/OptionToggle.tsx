import { useRef, type KeyboardEvent } from "react"
import { playSfx } from "../../sfx/sfx"

export interface ToggleOption<T extends string> {
  value: T
  label: string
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
 * A segmented toggle: every choice is on screen at once in one pill, and the
 * picked one is filled, so there's nothing to guess about what's next. Click
 * a choice to pick it; the left and right arrow keys move between them, as
 * in any radio group. Read-only players see the same pill without the
 * buttons responding.
 */
export function OptionToggle<T extends string>({ label, options, value, onChange }: OptionToggleProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const readOnly = onChange === null
  const index = options.findIndex((o) => o.value === value)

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
    <div className={`lb-toggle${readOnly ? " is-readonly" : ""}`} role="radiogroup" aria-label={label} aria-readonly={readOnly}>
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
            disabled={readOnly && !on}
            onClick={() => pick(o.value)}
            onKeyDown={readOnly ? undefined : (e) => onKey(e, i)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
