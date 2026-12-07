import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { DUBBL_EXTENSION, MAX_SCENES, type AvatarSpec } from "@dubbltake/shared"
import { saveScenePackage } from "../../../files/save-file"
import { useLibraryUi, useThumbnail } from "../../../library/library-ui"
import { playSfx } from "../../../sfx/sfx"
import { formatClock } from "../../format"
import { Avatar, Icon } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { plural } from "../lobby-model"
import { SceneThumb } from "../SceneThumb"
import { sceneSource } from "../../scene-source"
import type { BrowserScene } from "./browser-model"

/** The tab above a card's picture: in the game (with its round), or new to the library this visit. */
export type TileFlag = { kind: "in-game"; round: number } | { kind: "new" } | null

/** Someone who voted for a scene, for the avatars on its card. */
export interface Voter {
  id: string
  name: string
  avatar: AvatarSpec
}

/** Avatars shown on a card before "+N". */
const VOTERS_SHOWN = 3

/** Where a scene is from, and whether this player has it: the colour of the circle in the picture's corner. */
type Origin = "starter" | "custom-yours" | "custom-missing"

function originOf(scene: BrowserScene): Origin {
  return scene.source === "public" ? "starter" : scene.source === "mine" ? "custom-yours" : "custom-missing"
}

const ORIGIN_LABEL: Record<Origin, string> = {
  starter: "From the starter pack",
  "custom-yours": "Custom scene, in your library",
  "custom-missing": "Custom scene, not in your library yet",
}

/**
 * One scene in the Scene library. Its colours each mean one thing: Mint is
 * yours and in the game, Red is something you don't have yet (with the
 * button that fixes it), Butter is the starter pack, New and votes, and
 * the dark chips are facts.
 *
 * On the picture: top-left, a chip with where it's from ("Starter Pack"
 * with the box, on Butter; "Custom Scene" with the pencil and ruler, on
 * white); top-right, whether it's in your library: "Saved to library"
 * with ⋯, or a Red "Unsaved" with a Mint button that saves it; bottom-left, who
 * voted; bottom-right, roles and length. Above the picture, a tab: "In
 * the game" with its round (and a Mint outline), or "New". Under it, the
 * film over the name, and the round button for the game (Add or Vote).
 * The whole tile opens the scene's details.
 */
export function BrowserTile({
  scene,
  flag,
  action,
  onOpen,
  note,
  voters = [],
  played,
  menu,
  myVote = false,
  as: Tag = "li",
}: {
  scene: BrowserScene
  flag: TileFlag
  action: ReactNode
  onOpen: () => void
  /** Told after the film, e.g. which version this is when two are listed. */
  note?: string
  voters?: readonly Voter[]
  /** "Played yesterday", for a scene this browser played lately. */
  played?: string
  /** The picture's top-right corner, for your own copy: your scene's ⋯ menu (OwnSceneMenu), or Save to library (SaveToLibrary) on another player's. */
  menu?: ReactNode
  /** This player voted for it: a Butter ring around the picture, so their picks stand out. */
  myVote?: boolean
  as?: "li" | "div"
}) {
  const film = sceneSource(scene.title, scene.pack) ?? "Unknown source"
  const source = note ? `${film} · ${note}` : film
  const ui = useLibraryUi()
  const loaded = useThumbnail(scene.thumbnail ? null : ui, scene.thumbnailSha256 ?? undefined, scene.source === "room" ? "room" : "library")
  const origin = originOf(scene)
  const inGame = flag?.kind === "in-game"
  return (
    <Tag className={`sb-tile${inGame ? " is-added" : ""}${flag ? " has-tab" : ""}${myVote ? " is-my-vote" : ""}`} data-scene={scene.sceneHash}>
      {flag && (
        <span className={`sb-tile-tab is-${flag.kind}`}>
          {flag.kind === "in-game" ? (
            <>
              <Icon name="check" size={13} /> In the game · Round {flag.round}
            </>
          ) : (
            "New"
          )}
        </span>
      )}
      <span className="sb-tile-pic">
        <SceneThumb className="sb-tile-thumb" src={scene.thumbnail ?? loaded} missing="film" />
        <span className="sb-tile-badges" role="img" aria-label={`${plural(scene.roles, "role")}, ${formatClock(scene.durationMs / 1000)}`}>
          <span className="sb-tile-badge">
            <LobbyIcon name="people" size={14} /> {scene.roles}
          </span>
          <span className="sb-tile-badge">{formatClock(scene.durationMs / 1000)}</span>
        </span>
        {voters.length > 0 && (
          <span className="sb-tile-votes" role="img" aria-label={`${plural(voters.length, "vote")}: ${voters.map((v) => v.name).join(", ")}`}>
            <span className="sb-tile-voters">
              {voters.slice(0, VOTERS_SHOWN).map((v) => (
                <Avatar key={v.id} avatar={v.avatar} size="sm" />
              ))}
            </span>
            {voters.length > VOTERS_SHOWN ? `+${voters.length - VOTERS_SHOWN} ` : ""}
            {plural(voters.length, "vote")}
          </span>
        )}
      </span>
      {/*
        The picture's top edge: where it's from, then your copy's control (⋯, or Unsaved), in one row that
        wraps, so on a narrow card Unsaved goes under the origin chip. Beside the picture, not in it: the
        picture lifts on hover, which would put these under the tile's details link.
      */}
      <span className="sb-tile-top">
        <span className={`sb-origin is-${origin}`} role="img" aria-label={ORIGIN_LABEL[origin]}>
          {origin === "starter" ? <LobbyIcon name="box" size={14} /> : <Icon name="custom" size={15} />}
          {origin === "starter" ? "Starter Pack" : "Custom Scene"}
        </span>
        {menu}
      </span>
      <span className="sb-tile-row">
        <span className="sb-tile-text">
          <span className="sb-tile-source">{source}</span>
          <button type="button" className="sb-tile-name" onClick={onOpen}>
            {scene.title}
          </button>
          {played && <span className="sb-tile-played">{played}</span>}
        </span>
        {action}
      </span>
    </Tag>
  )
}

/**
 * Top-right on someone else's custom scene: a joined chip, a Red
 * "Unsaved" (it isn't in this player's library) and a Mint download
 * button on its right; hovering, the Mint grows to fill the chip and says
 * "Save to library", and pressing anywhere on it saves the scene. While saving, the label shows how far
 * it's got; if it failed, it says so and the button tries again. Its
 * parallel on your own scenes is OwnSceneMenu: "Saved to library" and ⋯.
 */
export function SaveToLibrary({ title, get, onGet }: { title: string; get: GetButtonState; onGet: () => void }) {
  if (get.state === "have") return null
  const busy = get.state === "queued" || get.state === "getting"
  const label = get.state === "queued" ? "Waiting..." : get.state === "getting" ? `Saving ${Math.round(get.percent)}%` : get.state === "failed" ? "Couldn't save" : "Unsaved"
  return (
    <button
      type="button"
      className={`sb-own is-unsaved is-${get.state}`}
      style={get.state === "getting" ? ({ "--sb-get": `${Math.round(get.percent)}%` } as CSSProperties) : undefined}
      aria-label={get.state === "failed" ? `Couldn't save ${title}. Try again` : busy ? `Saving ${title} to your library` : `Unsaved: save ${title} to your library`}
      disabled={busy}
      onClick={() => {
        playSfx("clack")
        onGet()
      }}
    >
      {/* At rest: the label and the Mint button. On hover, the Mint fills the chip: "Save to library". Both share one cell, so the chip is as wide as the wider. */}
      <span className="sb-own-rest">
        <span className="sb-own-label">{label}</span>
        <span className="sb-own-btn is-save">{get.state === "failed" ? <LobbyIcon name="retry" size={15} /> : <Icon name="download" size={15} />}</span>
      </span>
      <span className="sb-own-fill" aria-hidden="true">
        <Icon name="download" size={15} /> Save to library
      </span>
    </button>
  )
}

/**
 * A player's Vote button: a pill that says what it does. "Vote" (white,
 * outlined) until they vote, then "Voted" with a tick, filled Butter;
 * pressing it again takes the vote back. With no votes left it's greyed,
 * and pressing it shakes it (onBlocked, which the vote bar answers). It
 * shows on scenes already in the game too, so a vote there can be taken back.
 */
export function VoteButton({
  title,
  voted,
  left,
  onVote,
  onBlocked,
}: {
  title: string
  voted: boolean
  left: number
  onVote: (vote: boolean) => void
  onBlocked?: () => void
}) {
  const [shaking, setShaking] = useState(false)
  const out = !voted && left <= 0
  return (
    <button
      type="button"
      className={`sb-vote${voted ? " is-voted" : ""}${out ? " is-blocked" : ""}${shaking ? " is-shaking" : ""}`}
      aria-label={voted ? `Voted for ${title}: press to take it back` : out ? `Vote for ${title}: no votes left` : `Vote for ${title}`}
      aria-pressed={voted}
      aria-disabled={out || undefined}
      onClick={() => {
        if (out) {
          setShaking(true)
          onBlocked?.()
          return
        }
        playSfx(voted ? "clack" : "vote-land")
        onVote(!voted)
      }}
      onAnimationEnd={() => setShaking(false)}
    >
      {voted && <Icon name="check" size={16} />}
      {voted ? "Voted" : "Vote"}
    </button>
  )
}

/**
 * Top-right on your own scene: a joined white chip, "Saved to library" and
 * a ⋯ button on its right, the parallel of SaveToLibrary's "Unsaved" and
 * download button. ⋯ opens Download (.dubbl) and Remove, which asks first
 * inside the menu.
 */
export function OwnSceneMenu({ sceneHash, title }: { sceneHash: string; title: string }) {
  const ui = useLibraryUi()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      close()
    }
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey, true)
    }
  }, [open])

  function close() {
    setOpen(false)
    setConfirming(false)
    setError(null)
  }

  async function download() {
    const library = ui?.hub.getView().library
    if (!library) return
    try {
      saveScenePackage(await library.loadPackage(sceneHash))
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read it from this browser's storage.")
    }
  }

  return (
    <span className="sb-own is-saved sb-more" ref={root}>
      <span className="sb-own-label">Saved to library</span>
      <button type="button" className="sb-own-btn sb-more-btn" aria-label={`More for ${title}: download or remove`} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <Icon name="more" size={16} />
      </button>
      {open && (
        <span className="sb-more-menu" role="menu">
          {confirming ? (
            <span className="sb-more-confirm" role="alertdialog" aria-label="Remove this scene?">
              <span>Remove &ldquo;{title}&rdquo; from this browser? You can&apos;t undo this.</span>
              <span className="sb-more-actions">
                <button type="button" className="sb-more-pill" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="sb-more-pill is-danger"
                  onClick={() => {
                    playSfx("clack")
                    void ui?.hub.remove([sceneHash])
                    close()
                  }}
                >
                  Remove
                </button>
              </span>
            </span>
          ) : (
            <>
              <button type="button" role="menuitem" className="sb-more-item" onClick={() => void download()}>
                <Icon name="download" size={16} /> Download ({DUBBL_EXTENSION})
              </button>
              <button type="button" role="menuitem" className="sb-more-item is-danger" onClick={() => setConfirming(true)}>
                <Icon name="trash" size={16} /> Remove…
              </button>
            </>
          )}
          {error && <span className="sb-more-error">{error}</span>}
        </span>
      )}
    </span>
  )
}

/** Where saving someone else's scene to this browser's library is at. */
export type GetButtonState = { state: "get" } | { state: "queued" } | { state: "getting"; percent: number } | { state: "failed" } | { state: "have" }

/** The round Add button: a plus, a spinner while adding, then a tick, which takes the scene out again. */
export function AddButton({ title, added, busy, full, onToggle }: { title: string; added: boolean; busy: boolean; full: boolean; onToggle: () => void }) {
  const blocked = full && !added
  const label = added ? `Remove ${title} from the game` : blocked ? `The game is full: ${MAX_SCENES} scenes at most` : `Add ${title}`
  const [shaking, setShaking] = useState(false)
  return (
    <button
      type="button"
      className={`sb-add${added ? " is-added" : ""}${busy ? " is-busy" : ""}${blocked ? " is-blocked" : ""}${shaking ? " is-shaking" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={added}
      // Greyed when full, but still pressable: pressing it shakes it, and the count says why.
      aria-disabled={blocked || undefined}
      disabled={busy}
      onClick={() => {
        if (blocked) setShaking(true)
        onToggle()
      }}
      onAnimationEnd={() => setShaking(false)}
    >
      {added ? (
        <>
          <span className="sb-add-on">
            <Icon name="check" size={22} />
          </span>
          <span className="sb-add-off">
            <Icon name="close" size={20} />
          </span>
        </>
      ) : busy ? <span className="sb-spinner" /> : <LobbyIcon name="plus" size={22} />}
    </button>
  )
}

/** A grey stand-in tile while the public scenes load. */
export function SkeletonTile({ as: Tag = "li" }: { as?: "li" | "div" }) {
  return (
    <Tag className="sb-tile sb-tile--skeleton" aria-hidden="true">
      <span className="sb-skel sb-skel-pic" />
      <span className="sb-skel sb-skel-line" />
      <span className="sb-skel sb-skel-line is-short" />
    </Tag>
  )
}
