/**
 * One small picture per tutorial page, drawn from the game's own UI kit
 * (avatars, ticket stub, buttons) so it looks like the screens it explains.
 * Pictures only: hidden from screen readers and never clickable.
 */

import type { AvatarSpec } from "@dubbltake/shared"
import type { ReactNode } from "react"
import { Avatar, Button, Icon, RecordingLight, TicketStub } from "../../ui"
import type { TutorialPage } from "./tutorial-model"

const OLIVE: AvatarSpec = { shape: "oval", skin: "peach", hair: "bun", hairColor: "ginger", eyes: "sparkly", mouth: "big-grin" }
const JO: AvatarSpec = { shape: "square", skin: "cocoa", hair: "spikes", hairColor: "purple", eyes: "happy", mouth: "smile" }
const SAM: AvatarSpec = { shape: "square", skin: "sand", hair: "beanie", hairColor: "red", eyes: "shades", mouth: "smirk" }
const PRIYA: AvatarSpec = { shape: "oval", skin: "caramel", hair: "long", hairColor: "black", eyes: "lashes", mouth: "lipstick" }

const CODE = "QK7PZ"

export function TutorialArt({ page, you }: { page: TutorialPage; you: AvatarSpec }) {
  return (
    <div className={`tt-art tt-art--${page}`} aria-hidden inert>
      {ART[page](you)}
    </div>
  )
}

const ART: Record<TutorialPage, (you: AvatarSpec) => ReactNode> = {
  host: (you) => (
    <div className="tt-host">
      <span className="tt-host-you">
        <span className="tt-host-crown tt-pop" style={{ animationDelay: "0.5s" }}>
          <Icon name="crown" size={22} />
        </span>
        <Avatar avatar={you} size="lg" />
      </span>
      <span className="tt-press">
        <Button variant="ghost" size="lg" tabIndex={-1}>
          Host a game
        </Button>
      </span>
    </div>
  ),

  join: () => (
    <div className="tt-join">
      <div className="tt-join-ticket">
        <TicketStub code={CODE} />
      </div>
      <span className="tt-join-arrow">
        <Icon name="next" size={26} />
      </span>
      <span className="tt-join-field">
        <span className="tt-join-typed">{CODE}</span>
        <span className="tt-join-caret" />
      </span>
    </div>
  ),

  scenes: () => (
    <ul className="tt-scenes">
      <SceneRow name="Lighthouse" tint="var(--c-hair-blue)" />
      <SceneRow name="Space tea" tint="var(--c-hair-purple)" />
      <li className="tt-scenes-add">
        <span className="tt-scenes-plus">+</span>
        Add scene
      </li>
    </ul>
  ),

  play: (you) => (
    <div className="tt-play">
      <div className="tt-play-crowd">
        {[you, JO, SAM, PRIYA].map((avatar, i) => (
          <span key={i} className="tt-pop" style={{ animationDelay: `${0.1 + i * 0.12}s` }}>
            <Avatar avatar={avatar} size="md" />
          </span>
        ))}
      </div>
      <span className="tt-press">
        <Button variant="mint" size="lg" icon="play" tabIndex={-1}>
          Start game
        </Button>
      </span>
    </div>
  ),

  dub: (you) => (
    <div className="tt-desk">
      <div className="tt-desk-top">
        <Avatar avatar={you} size="sm" />
        <span className="tt-desk-role">Captain</span>
        <RecordingLight on />
      </div>
      <p className="tt-desk-line">Hold the door, I'm almost there!</p>
      <div className="tt-desk-timeline">
        <span className="tt-desk-take" />
        <span className="tt-desk-playhead" />
      </div>
      <span className="tt-desk-record">
        <Icon name="record" size={22} />
      </span>
    </div>
  ),

  reveal: (you) => (
    <div className="tt-reveal">
      <div className="tt-screen tt-screen--small">
        <div className="tt-screen-picture">
          <Icon name="play" size={32} />
        </div>
      </div>
      <div className="tt-reveal-crowd">
        <Avatar avatar={you} size="md" reaction="😂" />
        <Avatar avatar={JO} size="md" reaction="👏" />
        <Avatar avatar={SAM} size="md" status={<Icon name="star" size={14} />} />
        <Avatar avatar={OLIVE} size="md" reaction="🔥" />
      </div>
    </div>
  ),

  privacy: (you) => (
    <div className="tt-p2p">
      <svg className="tt-p2p-lines" viewBox="0 0 300 150" preserveAspectRatio="none">
        <line x1="150" y1="34" x2="64" y2="116" />
        <line x1="150" y1="34" x2="236" y2="116" />
        <line x1="64" y1="116" x2="236" y2="116" />
      </svg>
      <span className="tt-p2p-node tt-p2p-node--top">
        <Avatar avatar={you} size="md" />
      </span>
      <span className="tt-p2p-node tt-p2p-node--left">
        <Avatar avatar={JO} size="md" />
      </span>
      <span className="tt-p2p-node tt-p2p-node--right">
        <Avatar avatar={PRIYA} size="md" />
      </span>
    </div>
  ),
}

/** A scene in the lobby's list, small: a coloured thumbnail and a name. */
function SceneRow({ name, tint }: { name: string; tint: string }) {
  return (
    <li className="tt-scenes-row">
      <span className="tt-scenes-thumb" style={{ background: tint }}>
        <Icon name="film" size={16} />
      </span>
      {name}
    </li>
  )
}
