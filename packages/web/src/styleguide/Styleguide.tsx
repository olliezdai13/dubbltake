/**
 * #styleguide: every token, component, transition and sound in the UI kit,
 * to review and sign off the look.
 */

import { useEffect, useState, type ReactNode } from "react"
import { holdSfxQuiet, playSfx, SFX_DESCRIPTIONS, SFX_SLOTS, sfxHasFile, useSfxSettings } from "../sfx"
import { getChannelGain, useVolumeMix } from "../audio/volume-mix"
import { MicSettings } from "../room/MicSettings"
import {
  Avatar,
  Button,
  Card,
  Icon,
  ICON_NAMES,
  IconButton,
  PlayerRow,
  RecordingLight,
  SettingsCog,
  TicketStub,
  TimerBar,
  TimerRing,
  Wordmark,
} from "../ui"
import { AvatarSheet } from "./AvatarSheet"
import { DemoFrame } from "./DemoFrame"
import { ExportToastDemo } from "./ExportToastDemo"
import { MicWizardGallery } from "./MicWizardGallery"
import { SceneTimelineGallery } from "./SceneTimelineGallery"
import { TrimBarGallery } from "./TrimBarGallery"
import { SAMPLE_AVATARS } from "./sample-avatars"
import "./styleguide.css"

const clock = () => Date.now()

const SWATCHES = [
  { name: "Cinema Red", hex: "#D90429", note: "Primary. Bright screens, the record light" },
  { name: "Deep Red", hex: "#A8031F", note: "Pressed and inactive on red" },
  { name: "Mint", hex: "#06D6A0", note: "Calls to action, timers, your turn" },
  { name: "Butter", hex: "#FFD166", note: "Character tags, markers, trophies" },
  { name: "Ink", hex: "#14101F", note: "Text, outlines, hard shadows" },
  { name: "Navy", hex: "#2B2D42", note: "Behind bright screens, dark stage" },
  { name: "Near black", hex: "#15161F", note: "Behind dark screens" },
  { name: "Slate", hex: "#3D405B", note: "Raised surfaces on dark" },
  { name: "Ice", hex: "#EDF2F4", note: "Text on dark" },
  { name: "Dim panel", hex: "#4A4E6E", note: "Side panels on dark screens" },
]

export function Styleguide({ onBack }: { onBack: () => void }) {
  return (
    <div className="dt-sg" data-theme="bright">
      <header className="dt-sg-top">
        <Wordmark size="sm" />
        <span className="dt-sg-top-title">Styleguide</span>
        <Button size="sm" variant="ghost" onClick={() => (window.location.hash = "#mocks")}>
          Screen mocks
        </Button>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back to the game
        </Button>
      </header>

      <section className="dt-sg-hero">
        <Wordmark size="xl" />
        <p className="dt-sg-tagline">Grab friends and dub over your favorite clips!</p>
        <div className="dt-sg-row">
          <Button size="lg" variant="mint" icon="play">
            Create room
          </Button>
          <Button size="lg" variant="ghost">
            Join with code
          </Button>
        </div>
      </section>

      <Section title="The room" lede="The shared in-room layout, live. Click through every transition, react, chat, and open the cog.">
        <DemoFrame />
      </Section>

      <Section title="Palette" lede="Retro cola. Flat colour only: no gradients, no blur.">
        <div className="dt-sg-swatches">
          {SWATCHES.map((s) => (
            <div key={s.hex} className="dt-sg-swatch">
              <span className="dt-sg-swatch-chip" style={{ background: s.hex }} />
              <strong>{s.name}</strong>
              <code>{s.hex}</code>
              <span>{s.note}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type" lede="A chunky display face for headings, the room code and results; a playful, readable face for everything else.">
        <div className="dt-sg-type">
          <div className="dt-display dt-sg-type-xl">That's a wrap!</div>
          <div className="dt-display dt-sg-type-lg">Round 2 of 3</div>
          <div className="dt-display dt-sg-type-md">The Haunted Lighthouse</div>
          <p className="dt-sg-script">"Nobody leaves this lighthouse until the fog lifts. Nobody!"</p>
          <p className="dt-sg-body">
            Body copy is set in the body face. Players see a short note before their first game: only play with people you know. Don't
            start games with strangers.
          </p>
        </div>
      </Section>

      <Section title="Buttons" lede="Chunky, outlined, and they press down into their shadow.">
        <div className="dt-sg-row">
          <Button variant="mint">Ready!</Button>
          <Button variant="red" icon="record">
            Record
          </Button>
          <Button variant="butter" icon="crown">
            Vote
          </Button>
          <Button variant="ghost">Skip</Button>
          <Button variant="mint" disabled>
            Waiting...
          </Button>
        </div>
        <div className="dt-sg-row">
          <Button size="sm" variant="mint">
            Small
          </Button>
          <Button size="md" variant="mint">
            Medium
          </Button>
          <Button size="lg" variant="mint">
            Large
          </Button>
        </div>
        <div className="dt-sg-row dt-sg-row--dark" data-theme="dark">
          <IconButton icon="previous" label="Previous" caption />
          <IconButton icon="original" label="Original" caption />
          <IconButton icon="record" label="Record" variant="red" size="lg" caption />
          <IconButton icon="play" label="Listen" caption />
          <IconButton icon="next" label="Next" variant="mint" caption />
          <IconButton icon="skip" label="Skip" caption />
          <IconButton icon="finish" label="Finish" variant="butter" caption />
        </div>
        <div className="dt-sg-icons">
          {ICON_NAMES.map((name) => (
            <span key={name} className="dt-sg-icon">
              <Icon name={name} size={28} />
              <code>{name}</code>
            </span>
          ))}
        </div>
      </Section>

      <Section title="Players" lede="Head avatars with a status badge and their latest reaction.">
        <div className="dt-sg-row">
          <Avatar avatar={SAMPLE_AVATARS[0]} seed="a" size="sm" />
          <Avatar avatar={SAMPLE_AVATARS[1]} seed="b" size="md" status="✓" />
          <Avatar avatar={SAMPLE_AVATARS[2]} seed="c" size="lg" reaction="😂" />
          <Avatar avatar={SAMPLE_AVATARS[3]} seed="d" size="xl" status="3/7" />
          <Avatar avatar={SAMPLE_AVATARS[4]} seed="e" size="lg" dimmed />
        </div>
        <div className="dt-sg-players">
          <PlayerRow id="you" name="Ollie" avatar={SAMPLE_AVATARS[0]} isHost isYou status="Ready" />
          <PlayerRow id="p2" name="Sam" avatar={SAMPLE_AVATARS[1]} badge="✓" reaction="🔥" status="Voted" />
          <PlayerRow id="p3" name="Priya" avatar={SAMPLE_AVATARS[2]} badge="48%" status="Downloading" />
          <PlayerRow id="p5" name="Kit with a really long name" avatar={SAMPLE_AVATARS[4]} connected={false} />
        </div>
      </Section>

      <Section
        title="Avatars"
        lede="Built from the SVG files in src/avatars/parts. Random avatars at every size, every hair on every face shape (with guides), then every part on a neutral avatar, for reviewing hand edits. The face never animates."
      >
        <AvatarSheet />
      </Section>

      <Section title="Ticket, timers and the recording light">
        <div className="dt-sg-row dt-sg-row--top">
          <div style={{ width: 260 }}>
            <TicketStub code="K7QF2" />
          </div>
          <LoopingTimers />
          <RecToggle />
        </div>
      </Section>

      <Section title="Cards" lede="White with ink text for anything with words on it.">
        <div className="dt-sg-cards">
          <Card>
            <h3 className="dt-display dt-sg-card-h">Paper</h3>
            <p>For body copy.</p>
          </Card>
          <Card tone="mint" interactive>
            <h3 className="dt-display dt-sg-card-h">Mint</h3>
            <p>Hover me.</p>
          </Card>
          <Card tone="butter" selected>
            <h3 className="dt-display dt-sg-card-h">Butter, selected</h3>
            <p>A picked card.</p>
          </Card>
          <Card tone="red">
            <h3 className="dt-display dt-sg-card-h">Red</h3>
            <p>Big moments.</p>
          </Card>
          <div data-theme="dark" className="dt-sg-dark-bg">
            <Card tone="raised">
              <h3 className="dt-display dt-sg-card-h">Raised (dark)</h3>
              <p>Slate on the studio.</p>
            </Card>
          </div>
        </div>
      </Section>

      <Section title="Mic setup" lede="The mic setup wizard, after the tutorial and from the cog's Run mic setup. One job per screen, one main button.">
        <MicWizardGallery />
      </Section>

      <Section title="Trim bar" lede="Choosing the part of a video to keep in the scene editor. Drag a handle, hold it still to fine-tune, or drag the kept part to move it.">
        <TrimBarGallery />
      </Section>

      <Section title="Scene timeline" lede="The scene editor's timeline on a five-minute scene, with the selected line's close-up from the line editor. Select a line, drag its edges, and hold an edge still to fine-tune.">
        <SceneTimelineGallery />
      </Section>

      <Section title="Export toast" lede="How a scene editor export is going, popped up at the bottom of the screen. Saved goes away by itself; a failure stays until closed.">
        <ExportToastDemo />
      </Section>

      <Section title="Sound effects" lede="Placeholders made in the browser until real files land in public/sfx/. Each one plays from its slot name.">
        <SfxBoard />
      </Section>
    </div>
  )
}

function Section({ title, lede, children }: { title: string; lede?: string; children: ReactNode }) {
  return (
    <section className="dt-sg-section">
      <h2 className="dt-display dt-sg-h">{title}</h2>
      {lede && <p className="dt-sg-lede">{lede}</p>}
      <div className="dt-sg-section-body">{children}</div>
    </section>
  )
}

function LoopingTimers() {
  const [endsAt, setEndsAt] = useState(() => Date.now() + 12_000)
  useEffect(() => {
    const t = window.setTimeout(() => setEndsAt(Date.now() + 12_000), Math.max(0, endsAt - Date.now()) + 1500)
    return () => window.clearTimeout(t)
  }, [endsAt])
  return (
    <div className="dt-sg-timers">
      <TimerRing endsAt={endsAt} durationMs={12_000} hostNow={clock} />
      <TimerRing endsAt={endsAt} durationMs={12_000} hostNow={clock} size={110} />
      <div className="dt-sg-timerbar" data-theme="dark">
        <TimerBar endsAt={endsAt} durationMs={12_000} hostNow={clock} label="Voting" />
      </div>
    </div>
  )
}

function RecToggle() {
  const [on, setOn] = useState(true)
  return (
    <div className="dt-sg-col">
      <RecordingLight on={on} />
      <Button size="sm" variant="ghost" onClick={() => setOn(!on)}>
        {on ? "Stop" : "Start"} recording
      </Button>
    </div>
  )
}

function SfxBoard() {
  const sfx = useSfxSettings()
  useVolumeMix()
  const [quiet, setQuiet] = useState<(() => void) | null>(null)
  useEffect(() => () => quiet?.(), [quiet])
  return (
    <div>
      <div className="dt-sg-row">
        <SettingsCog micTest={<MicSettings onSetUp={() => console.info("[styleguide] mic setup")} />} />
        <span className="dt-sg-muted">SFX plays at {Math.round(getChannelGain("sfx") * 100)}%{sfx.quiet ? ", quiet" : ""}</span>
        <Button
          size="sm"
          variant={quiet ? "red" : "ghost"}
          onClick={() => {
            if (quiet) return setQuiet(null)
            const release = holdSfxQuiet()
            setQuiet(() => release)
          }}
        >
          {quiet ? "Quiet mode on (recording)" : "Try quiet mode"}
        </Button>
      </div>
      <div className="dt-sg-sfx">
        {SFX_SLOTS.map((slot) => (
          <button key={slot} type="button" className="dt-sg-sfx-btn" onClick={() => playSfx(slot)}>
            <span className="dt-sg-sfx-name">
              <Icon name="volume" size={18} /> {slot}
            </span>
            <span className="dt-sg-sfx-desc">{SFX_DESCRIPTIONS[slot]}</span>
            <span className={`dt-sg-sfx-src${sfxHasFile(slot) ? " is-file" : ""}`}>{sfxHasFile(slot) ? "file" : "placeholder"}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
