/**
 * Segmented selector for "Number of speaking roles?" (Auto, or 1 to 8).
 * Shown after a video is dropped so .dubbl users never see an irrelevant
 * control, and video authors can confirm the role count before processing.
 */

import { playSfx } from "../sfx/sfx"
import { Icon } from "../ui"
import { SPEAKER_CHOICES } from "./launcher-model"

interface SpeakerPickerProps {
  value: number | null
  onChange: (value: number | null) => void
  disabled?: boolean
}

export function SpeakerPicker({ value, onChange, disabled = false }: SpeakerPickerProps) {
  return (
    <div className="ed-speakers">
      <div className="ed-speakers-meta">
        <span className="ed-speakers-title">
          <Icon name="players" size={18} />
          <span>Number of speaking roles?</span>
        </span>
        <span className="ed-speakers-sub">An accurate count improves voice removal AI quality</span>
      </div>

      <div className="ed-speaker-tray" role="radiogroup" aria-label="Number of speaking roles?">
        {SPEAKER_CHOICES.map((choice, index) => {
          const selected = value === choice
          const isAuto = choice === null
          return (
            <span key={choice ?? "auto"} className="ed-speaker-slot">
              {index === 1 && <span className="ed-speaker-sep" aria-hidden="true" />}
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={isAuto ? "Auto (detect speaking roles)" : `${choice} ${choice === 1 ? "speaking role" : "speaking roles"}`}
                disabled={disabled}
                className={`ed-speaker-opt${isAuto ? " is-auto" : ""}${selected ? " is-on" : ""}`}
                onClick={() => {
                  if (!selected) {
                    playSfx("click")
                    onChange(choice)
                  }
                }}
              >
                {isAuto ? "Auto" : choice}
              </button>
            </span>
          )
        })}
      </div>
    </div>
  )
}
