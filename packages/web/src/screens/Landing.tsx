import { useId, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { MAX_NAME_LENGTH, oneLine, randomAvatar, sanitizeAvatar, typingText, type AvatarSpec } from "@dubbltake/shared"
import { describeAvatar } from "../avatars/catalog"
import { forgetLastRoomCode, lastRoom } from "../networking/player-identity"
import { AppFrame, Avatar, Button, Card, Icon, SettingsCog, Stage, Wordmark } from "../ui"
import { MicSettings } from "../room/MicSettings"
import { AvatarParts } from "./AvatarCreator"
import { MicWizard, type MicSetupSource } from "../mic-setup/MicWizard"
import { LibraryProvider, roomLibraryUi } from "../library/library-ui"
import { fileUrl, SCENES_URL } from "../starter/scenes-host"
import { LobbyIcon } from "./lobby/lobby-icons"
import { SceneBrowser, type SceneBrowserActions } from "./lobby/browser/SceneBrowser"
import { LibraryPromptDialog } from "./lobby/LibraryPrompt"
import { starterPack } from "../starter/starter-pack"
import { Tutorial } from "./tutorial/Tutorial"
import { analytics } from "../analytics"
import { hasAcceptedPrivacy, hasSeenTutorial, opensByItself } from "./tutorial/tutorial-model"
import "./landing.css"

interface LandingProps {
  onHost: (name: string, avatar: AvatarSpec) => void
  onJoin: (roomCode: string, name: string, avatar: AvatarSpec) => void
  joining: boolean
  error: string | null
  /** Opens the scene editor, for making a scene to host. */
  onOpenEditor: () => void
}

/**
 * Landing: a name, an avatar, and into a room, as fast as possible. One compact
 * card in two halves, who you are (avatar and name) and where you're going
 * (join with a code, or host), side by side on a computer and stacked on a
 * phone, so it fits on one phone screen with room to spare. First-time players
 * get the tutorial first (ending with the privacy notice), then a mic setup
 * prompt over this page, which every run of the tutorial ends in; "Tutorial"
 * opens it again.
 */
export function Landing({ onHost, onJoin, joining, error, onOpenEditor }: LandingProps) {
  // Filled in from the last room joined, so getting back in after closing the tab is one click.
  const [last] = useState(lastRoom)
  // The name last typed here wins, whether it was used to host, join or just open the editor.
  const [name, setName] = useState(() => savedName() ?? last?.name ?? "")
  const [roomCode, setRoomCode] = useState(last?.roomCode ?? "")
  const [avatar, setAvatar] = useState(savedAvatar)
  const [editing, setEditing] = useState(false)
  // What's missing, said next to its field, instead of a disabled button that doesn't say why.
  const [missing, setMissing] = useState<"name" | "code" | null>(null)
  // What opened the tutorial, and so the mic setup it ends in: null while closed.
  const [tutorial, setTutorial] = useState<TutorialOpener | null>(() =>
    opensByItself({ tutorial: hasSeenTutorial() }) ? "first-visit" : null,
  )
  const [micSetup, setMicSetup] = useState<MicSetupSource | null>(null)
  const [managing, setManaging] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const partsId = useId()
  const nameHintId = useId()
  const codeHintId = useId()
  const reduceMotion = useReducedMotion()
  const trimmedName = oneLine(name, MAX_NAME_LENGTH)
  const pickAvatar = (next: AvatarSpec) => {
    analytics.trackOnce("avatar", "avatar_customised")
    setAvatar(next)
    saveAvatar(next)
  }

  /** Points at the field that needs filling in: a hint under it, the cursor in it and a little shake. */
  const ask = (field: "name" | "code") => {
    setMissing(field)
    const input = (field === "name" ? nameInput : codeInput).current
    input?.focus()
    if (!reduceMotion) input?.animate(NUDGE, { duration: 320, easing: "ease-out" })
  }
  const join = () => {
    if (!trimmedName) return ask("name")
    if (!roomCode.trim()) return ask("code")
    onJoin(roomCode, trimmedName, avatar)
  }
  const host = () => {
    if (!trimmedName) return ask("name")
    onHost(trimmedName, avatar)
  }

  return (
    <AppFrame
      theme="bright"
      mainOnly
      pageScroll
      pageSize={{ width: 810, minHeight: 600 }}
      cog={<SettingsCog micTest={<MicSettings onSetUp={() => setMicSetup("settings")} />} />}
    >
      <Stage screenKey="landing" transition="swap" enteredAt={0} hostNow={Date.now}>
        {/* Always rendered, under the tutorial too, so a first visit (and a crawler) still gets the heading and what the game is. */}
        <div className="dt-landing" inert={tutorial !== null || micSetup !== null}>
          <header className="dt-landing-hero">
            <Wordmark size="xl" />
            <h1 className="dt-landing-title">Dub over movie scenes with friends</h1>
            <p className="dt-landing-tagline">
              A free party game in your browser: pick a scene, record your lines, then watch everyone's takes play as one dub.
            </p>
          </header>

          {/* Two halves: who you are (avatar and name), then where you're going (join or host). */}
          <Card className="dt-landing-form">
            <section className="dt-landing-you" aria-label="You">
              <div className="dt-landing-preview" role="img" aria-label={describeAvatar(avatar)}>
                <Avatar avatar={avatar} seed="you" size="xl" />
              </div>
              <div className="dt-landing-you-fields">
                <label className="dt-landing-field">
                  <span className="dt-landing-label">Your name</span>
                  <input
                    ref={nameInput}
                    className="dt-input dt-landing-input"
                    type="text"
                    value={name}
                    maxLength={MAX_NAME_LENGTH}
                    placeholder="Nickname"
                    autoComplete="nickname"
                    enterKeyHint="next"
                    aria-invalid={missing === "name" || undefined}
                    aria-describedby={missing === "name" ? nameHintId : undefined}
                    onChange={(e) => {
                      const typed = typingText(e.target.value, MAX_NAME_LENGTH)
                      setName(typed)
                      saveName(typed)
                      if (missing === "name") setMissing(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !editing) codeInput.current?.focus()
                    }}
                  />
                </label>
                {missing === "name" && (
                  <p className="dt-landing-hint" id={nameHintId} role="alert">
                    Add your name first, so friends know it's you.
                  </p>
                )}
                <div className="dt-landing-avatar-btns">
                  <Button variant="ghost" size="sm" icon="dice" onClick={() => pickAvatar(randomAvatar())}>
                    Shuffle
                  </Button>
                  <Button
                    variant={editing ? "butter" : "ghost"}
                    size="sm"
                    icon={editing ? "check" : "edit"}
                    aria-expanded={editing}
                    aria-controls={partsId}
                    onClick={() => setEditing((open) => !open)}
                  >
                    {editing ? "Done" : "Edit"}
                  </Button>
                </div>
              </div>
            </section>

            {/* Edit swaps the join and host half for the part pickers, so the card never grows two editors' worth. */}
            <AnimatePresence mode="wait" initial={false}>
              {editing ? (
                <motion.section
                  key="parts"
                  className="dt-landing-side dt-landing-parts"
                  aria-label="Edit avatar"
                  {...SWAP}
                  transition={{ duration: reduceMotion ? 0 : 0.14 }}
                >
                  <AvatarParts id={partsId} avatar={avatar} onChange={pickAvatar} />
                </motion.section>
              ) : (
                <motion.section
                  key="go"
                  className="dt-landing-side dt-landing-go"
                  aria-label="Play"
                  {...SWAP}
                  transition={{ duration: reduceMotion ? 0 : 0.14 }}
                >
                  {/* Most players are joining a friend's room, so joining is the primary action, on top. */}
                  <form
                    className="dt-landing-field"
                    onSubmit={(e) => {
                      e.preventDefault()
                      join()
                    }}
                  >
                    <label className="dt-landing-label" htmlFor={`${codeHintId}-input`}>
                      Join a friend
                    </label>
                    <div className="dt-landing-join">
                      <span className="dt-landing-code">
                        <Icon name="ticket" size={22} />
                        <input
                          ref={codeInput}
                          id={`${codeHintId}-input`}
                          className="dt-input dt-landing-input"
                          type="text"
                          placeholder="Room code"
                          value={roomCode}
                          maxLength={5}
                          autoComplete="off"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          enterKeyHint="go"
                          aria-invalid={missing === "code" || undefined}
                          aria-describedby={missing === "code" ? codeHintId : undefined}
                          onChange={(e) => {
                            setRoomCode(e.target.value)
                            if (missing === "code") setMissing(null)
                            // Editing the code means they're not going back to that room, so don't offer it again.
                            forgetLastRoomCode()
                          }}
                        />
                      </span>
                      <Button type="submit" variant="mint" size="lg" icon="play" className="dt-landing-join-btn" disabled={joining}>
                        {joining ? "Joining..." : "Join"}
                      </Button>
                    </div>
                  </form>
                  {/* Join and host errors ("no room with that code"), right under the code they're about. */}
                  {missing === "code" ? (
                    <p className="dt-landing-hint" id={codeHintId} role="alert">
                      Type the room code from your friend's screen.
                    </p>
                  ) : (
                    error && (
                      <p className="dt-landing-error" role="alert">
                        {error}
                      </p>
                    )
                  )}
                  <p className="dt-landing-or" aria-hidden="true">
                    <span>or</span>
                  </p>
                  <Button variant="ghost" size="md" className="dt-landing-host" disabled={joining} onClick={host}>
                    Host a game
                  </Button>
                  <p className="dt-landing-host-note">Pick the scenes, then send friends your room code. Or play Solo to try it out.</p>
                </motion.section>
              )}
            </AnimatePresence>
          </Card>

          <p className="dt-landing-links">
            <Button variant="ghost" size="sm" icon="play" onClick={() => setTutorial("tutorial-replay")}>
              Tutorial
            </Button>
            {/* The editor needs a computer (DesktopOnly), so phones don't get the button (landing.css). */}
            <Button variant="ghost" size="sm" icon="custom" className="dt-landing-editor" onClick={onOpenEditor}>
              Custom scene editor
            </Button>
            {/* The scenes kept in this browser: added, made, kept from games or got from hosts. */}
            <Button variant="ghost" size="sm" onClick={() => setManaging(true)}>
              <LobbyIcon name="library" size={18} /> Scene library
            </Button>
          </p>
        </div>
      </Stage>
      {/* After the landing content in the page, as a dialog over it. */}
      {tutorial && (
        <Tutorial
          avatar={avatar}
          privacyAccepted={hasAcceptedPrivacy()}
          onDone={() => {
            // The tutorial always ends in mic setup, however it closes, so a player who put it off
            // finds it again (and learns it's in the settings cog) by replaying Tutorial.
            setMicSetup(tutorial)
            setTutorial(null)
          }}
        />
      )}
      {managing && (
        // Outside a room: this browser's scenes and the public ones, opened on Your custom scenes.
        <LibraryProvider value={LANDING_LIBRARY}>
          <LibraryPromptDialog />
          <SceneBrowser actions={LANDING_BROWSER} players={[]} initial={{ view: { kind: "yours" } }} onDone={() => setManaging(false)} />
        </LibraryProvider>
      )}
      {micSetup && (
        <MicWizard
          kicker={micSetup === "settings" ? "Settings" : "Before your first game"}
          leaveLabel={micSetup === "settings" ? "Cancel" : "Later"}
          source={micSetup}
          onClose={() => setMicSetup(null)}
        />
      )}
    </AppFrame>
  )
}

/** What opened the tutorial, which ends in mic setup: a first visit, or the Tutorial button. */
type TutorialOpener = Exclude<MicSetupSource, "settings">

/** The Scene library outside a room: this browser's scenes, nobody else's. */
const LANDING_LIBRARY = roomLibraryUi(null)
const LANDING_BROWSER: SceneBrowserActions = {
  getCatalog: starterPack.getCatalog,
  thumbnailUrl: (sha256) => fileUrl(SCENES_URL, sha256),
  getManifest: starterPack.getManifest,
}

/** A little side-to-side shake for a field that needs filling in. */
const NUDGE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-6px)" },
  { transform: "translateX(6px)" },
  { transform: "translateX(-3px)" },
  { transform: "translateX(0)" },
]

/** The card's second half fading between join-or-host and the part pickers. */
const SWAP = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } } as const

const AVATAR_KEY = "dubbltake.avatar"
const NAME_KEY = "dubbltake.name"

/**
 * The avatar this browser last made. A first visit gets one at random (and
 * keeps it), so a room of new players doesn't all wear the same face. An old
 * saved emoji, or anything that isn't an avatar object, counts as none.
 * Storage may be unavailable, so it falls back to a random one each time.
 */
function savedAvatar(): AvatarSpec {
  try {
    const saved = parseSaved(localStorage.getItem(AVATAR_KEY))
    if (saved) return saved
  } catch {
    return randomAvatar()
  }
  const avatar = randomAvatar()
  saveAvatar(avatar)
  return avatar
}

function parseSaved(raw: string | null): AvatarSpec | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    return typeof value === "object" && value !== null && !Array.isArray(value) ? sanitizeAvatar(value) : null
  } catch {
    return null
  }
}

function saveAvatar(avatar: AvatarSpec): void {
  try {
    localStorage.setItem(AVATAR_KEY, JSON.stringify(avatar))
  } catch {
    // Not remembered, which is fine.
  }
}

/** The name this browser last typed on the landing screen, or null if none (or no storage). */
function savedName(): string | null {
  try {
    return localStorage.getItem(NAME_KEY)
  } catch {
    return null
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // Not remembered, which is fine.
  }
}
