import { AVATAR_PARTS, type AvatarSpec } from "@dubbltake/shared"
import { useId } from "react"
import { PART_NAMES, HAIR_COLORS, SKIN_TONES, type Swatch } from "../avatars/catalog"
import { playSfx } from "../sfx/sfx"
import { IconButton } from "../ui"
import "./avatar-creator.css"

export interface AvatarPartsProps {
  avatar: AvatarSpec
  /** Every change, as it happens. */
  onChange: (avatar: AvatarSpec) => void
  /** For the edit button's aria-controls. */
  id?: string
}

/**
 * The landing page's avatar part pickers: a row per part. The landing page
 * shows the preview, Shuffle and Edit; these rows stay hidden until Edit opens
 * them.
 */
export function AvatarParts({ avatar, onChange, id }: AvatarPartsProps) {
  const set = <K extends keyof AvatarSpec>(field: K, value: AvatarSpec[K]) => {
    if (avatar[field] === value) return
    playSfx("click")
    onChange({ ...avatar, [field]: value })
  }

  return (
    <div className="dt-creator" id={id} role="group" aria-label="Avatar parts">
      <Choices label="Face" field="shape" avatar={avatar} onPick={set} />
      <Swatches label="Skin" field="skin" swatches={SKIN_TONES} avatar={avatar} onPick={set} />
      <Stepper label="Hair" field="hair" avatar={avatar} onPick={set} />
      <Swatches label="Hair colour" field="hairColor" swatches={HAIR_COLORS} avatar={avatar} onPick={set} />
      <Stepper label="Eyes" field="eyes" avatar={avatar} onPick={set} />
      <Stepper label="Mouth" field="mouth" avatar={avatar} onPick={set} />
    </div>
  )
}

type Pick = <K extends keyof AvatarSpec>(field: K, value: AvatarSpec[K]) => void

interface RowProps<K extends keyof AvatarSpec> {
  label: string
  field: K
  avatar: AvatarSpec
  onPick: Pick
}

/** Face shapes: a radio group of word blocks; the picked one is the raised Mint block. */
function Choices<K extends keyof AvatarSpec>({ label, field, avatar, onPick }: RowProps<K>) {
  const name = useId()
  const names = PART_NAMES[field] as Record<string, string>
  return (
    <div className="dt-creator-row" role="radiogroup" aria-label={label}>
      <span className="dt-creator-label" aria-hidden="true">
        {label}
      </span>
      <div className="dt-creator-opts">
        {AVATAR_PARTS[field].map((id) => (
          <label key={id} className={`dt-creator-choice${avatar[field] === id ? " is-on" : ""}`}>
            <input type="radio" name={name} checked={avatar[field] === id} onChange={() => onPick(field, id)} />
            {names[id]}
          </label>
        ))}
      </div>
    </div>
  )
}

/** Skin and hair colour: a radio group of round swatches; the picked one gets a ring. */
function Swatches<K extends "skin" | "hairColor">({
  label,
  field,
  swatches,
  avatar,
  onPick,
}: RowProps<K> & { swatches: Record<AvatarSpec[K], Swatch> }) {
  const name = useId()
  return (
    <div className="dt-creator-row" role="radiogroup" aria-label={label}>
      <span className="dt-creator-label" aria-hidden="true">
        {label}
      </span>
      <div className="dt-creator-opts dt-creator-swatches">
        {AVATAR_PARTS[field].map((id) => {
          const swatch = swatches[id]
          return (
            <label key={id} className={`dt-creator-swatch${avatar[field] === id ? " is-on" : ""}`} title={swatch.name}>
              <input
                type="radio"
                name={name}
                aria-label={swatch.name}
                checked={avatar[field] === id}
                onChange={() => onPick(field, id)}
              />
              <span style={{ background: swatch.color }} />
            </label>
          )
        })}
      </div>
    </div>
  )
}

/** Hair, eyes and mouth: previous and next around the part's name. Both ends wrap around. */
function Stepper<K extends "hair" | "eyes" | "mouth">({ label, field, avatar, onPick }: RowProps<K>) {
  const ids = AVATAR_PARTS[field]
  const names = PART_NAMES[field] as Record<string, string>
  const at = Math.max(0, ids.indexOf(avatar[field]))
  const step = (by: number) => onPick(field, ids[(at + by + ids.length) % ids.length])
  const lower = label.toLowerCase()
  return (
    <div className="dt-creator-row" role="group" aria-label={label}>
      <span className="dt-creator-label" aria-hidden="true">
        {label}
      </span>
      <div className="dt-creator-opts dt-creator-stepper">
        <IconButton icon="previous" label={`Previous ${lower}`} size="sm" clickSound={false} onClick={() => step(-1)} />
        <span className="dt-creator-part" aria-live="polite">
          {names[avatar[field]]}
        </span>
        <IconButton icon="next" label={`Next ${lower}`} size="sm" clickSound={false} onClick={() => step(1)} />
      </div>
    </div>
  )
}
