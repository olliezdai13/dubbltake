import { AVATAR_FIELDS, AVATAR_PARTS, DEFAULT_AVATAR, randomAvatar, type AvatarSpec } from "@dubbltake/shared"
import { useState } from "react"
import { PART_NAMES } from "../avatars/catalog"
import { Avatar, Button } from "../ui"
import { AvatarFitGrid } from "./AvatarFitGrid"

const SIZES = ["sm", "md", "lg", "xl"] as const

const FIELD_TITLES: Record<keyof AvatarSpec, string> = {
  shape: "Face shapes",
  skin: "Skin",
  hair: "Hair",
  hairColor: "Hair colour",
  eyes: "Eyes",
  mouth: "Mouths",
}

const randomCrowd = () => Array.from({ length: 6 }, () => randomAvatar())

/**
 * The styleguide's Avatars section: random avatars at every size, and every
 * part on a neutral avatar. This is where hand edits to the part files get
 * reviewed (src/avatars/README.md).
 */
export function AvatarSheet() {
  const [crowd, setCrowd] = useState(randomCrowd)
  return (
    <>
      <div className="dt-sg-av-sizes">
        {SIZES.map((size) => (
          <div key={size} className="dt-sg-row">
            <code className="dt-sg-av-size">{size}</code>
            {crowd.map((avatar, i) => (
              <Avatar key={i} avatar={avatar} seed={`p${i}`} size={size} />
            ))}
          </div>
        ))}
        <Button variant="butter" size="sm" icon="dice" onClick={() => setCrowd(randomCrowd())}>
          Shuffle
        </Button>
      </div>
      <AvatarFitGrid />
      {AVATAR_FIELDS.map((field) => {
        const names = PART_NAMES[field] as Record<string, string>
        return (
          <div key={field} className="dt-sg-av-part">
            <h3 className="dt-display dt-sg-av-title">{FIELD_TITLES[field]}</h3>
            <div className="dt-sg-av-grid">
              {AVATAR_PARTS[field].map((id) => (
                <figure key={id} className="dt-sg-av-cell">
                  <Avatar avatar={{ ...DEFAULT_AVATAR, [field]: id }} size="xl" />
                  <figcaption>
                    {names[id]}
                    <code>{id}</code>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )
      })}
    </>
  )
}
