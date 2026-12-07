import { AVATAR_HAIRS, AVATAR_SHAPES, DEFAULT_AVATAR, type AvatarSpec } from "@dubbltake/shared"
import { useState } from "react"
import { PART_NAMES } from "../avatars/catalog"
import { composeAvatar, CORE_FACE_PATH, fileGroup } from "../avatars/registry"
import { Avatar } from "../ui"

/** The eye line every face shape shares (src/avatars/README.md, "One shared cranium"). */
const EYE_LINE = 64

/** The core face from its own file, as a dashed outline, plus the eye line. Drawn over an avatar when guides are on. */
function GuideOverlay() {
  const core = fileGroup(CORE_FACE_PATH, "face") ?? ""
  return (
    <svg className="dt-sg-fit-guide" viewBox="0 0 120 120" aria-hidden="true">
      {/* Our own bundled part file, never peer input. */}
      <g className="dt-sg-fit-core" dangerouslySetInnerHTML={{ __html: core }} />
      <line x1="0" x2="120" y1={EYE_LINE} y2={EYE_LINE} className="dt-sg-fit-eyeline" />
    </svg>
  )
}

/**
 * Every hair on every face shape (each set is Oval, Square), on
 * the bare 120 canvas (dashed frame) and as 32px tiles. This is where the art
 * gets checked by eye: hair must cover the cranium edge on every shape, and
 * nothing may cross the frame.
 */
export function AvatarFitGrid() {
  const [guides, setGuides] = useState(false)
  const spec = (hair: AvatarSpec["hair"], shape: AvatarSpec["shape"]): AvatarSpec => ({ ...DEFAULT_AVATAR, hair, shape })

  return (
    <div className="dt-sg-fit">
      <div className="dt-sg-fit-head">
        <h3 className="dt-display dt-sg-av-title">Hair on every face shape</h3>
        <label className="dt-sg-fit-toggle">
          <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />
          Show guides
        </label>
      </div>

      <div className="dt-sg-fit-grid">
        {AVATAR_HAIRS.map((hair) => (
          <figure key={hair} className="dt-sg-fit-set">
            <figcaption>{PART_NAMES.hair[hair]}</figcaption>
            <div className="dt-sg-fit-row">
              {AVATAR_SHAPES.map((shape) => (
                <span key={shape} className="dt-sg-fit-canvas" title={`${PART_NAMES.hair[hair]} on ${PART_NAMES.shape[shape]}`}>
                  {/* Markup built only from bundled part files (avatars/registry.ts). */}
                  <span className="dt-sg-fit-art" dangerouslySetInnerHTML={{ __html: composeAvatar(spec(hair, shape)) }} />
                  {guides && <GuideOverlay />}
                </span>
              ))}
            </div>
          </figure>
        ))}
      </div>

      <h3 className="dt-display dt-sg-av-title">At 32px</h3>
      <div className="dt-sg-fit-small">
        {AVATAR_HAIRS.map((hair) => (
          <div key={hair} className="dt-sg-fit-smallset" title={PART_NAMES.hair[hair]}>
            {AVATAR_SHAPES.map((shape) => (
              <Avatar key={shape} avatar={spec(hair, shape)} seed={shape} size="sm" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
