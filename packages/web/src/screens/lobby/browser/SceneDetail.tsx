import { useEffect, useState } from "react"
import type { GetButtonState } from "./BrowserTile"
import { DUBBL_EXTENSION, LICENCES, licenceTerms, MAX_SCENES, VIDEO_QUALITIES, type SceneManifest } from "@dubbltake/shared"
import { saveScenePackage } from "../../../files/save-file"
import { useHubView, useLibraryUi, useThumbnail } from "../../../library/library-ui"
import { formatClock } from "../../format"
import { Button, Icon } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { plural } from "../lobby-model"
import { sceneSource } from "../../scene-source"
import { SceneThumb } from "../SceneThumb"
import { detailsOf, formatDate, formatSize, viaLabel, type BrowserScene, type SceneDetails } from "./browser-model"

type Shown = { state: "loading" } | { state: "failed" } | { state: "ready"; details: SceneDetails } | { state: "unknown" }

/** The host's part: adding the scene to the game, or taking it out. */
interface GameControl {
  added: boolean
  busy: boolean
  full: boolean
  onToggle: () => void
}

/**
 * One scene's details, in place of the tiles: its picture, numbers, every
 * role with how many lines it has, and where it's from under which
 * licence. A library scene adds what the library knows (size, quality,
 * dates, how it came in) and what to do with it: download it as a
 * .dubbl, or remove it (asking first).
 * A public scene's roles and licence come from its manifest, fetched on
 * opening; a library scene has it; someone else's scene in the room only
 * has its listing until it's got.
 */
export function SceneDetail({
  scene,
  getManifest,
  owners,
  game,
  get,
}: {
  scene: BrowserScene
  /** A public scene's manifest. */
  getManifest?: (sceneHash: string) => Promise<SceneManifest>
  /** Someone else's scene: whose, e.g. "Olive's". */
  owners: string | null
  /** The host's Add to game. Null for players. */
  game: GameControl | null
  /** Someone else's scene: getting it into this browser's. */
  get: { state: GetButtonState; onGet: () => void } | null
}) {
  const ui = useLibraryUi()
  const hub = useHubView(ui?.hub)
  const kept = scene.source === "mine" ? hub.library?.get(scene.sceneHash) : undefined
  const [fetched, setFetched] = useState<Shown>({ state: "loading" })
  const [attempt, setAttempt] = useState(0)
  const { sceneHash } = scene
  const source = sceneSource(scene.title, scene.pack)
  const blocked = game ? game.full && !game.added : false
  const [shaking, setShaking] = useState(false)
  const loaded = useThumbnail(scene.thumbnail ? null : ui, scene.thumbnailSha256 ?? undefined, scene.source === "room" ? "room" : "library")

  useEffect(() => {
    if (scene.source !== "public" || !getManifest) return
    let current = true
    getManifest(sceneHash).then(
      (manifest) => current && setFetched({ state: "ready", details: detailsOf(sceneHash, manifest) }),
      () => current && setFetched({ state: "failed" }),
    )
    return () => {
      current = false
    }
  }, [scene.source, sceneHash, getManifest, attempt])

  const shown: Shown = kept ? { state: "ready", details: detailsOf(sceneHash, kept.manifest) } : scene.source === "room" ? { state: "unknown" } : fetched
  const retry = () => {
    setFetched({ state: "loading" })
    setAttempt(attempt + 1)
  }

  return (
    <article className="sb-detail">
      <div className="sb-detail-main">
        <SceneThumb className="sb-detail-thumb" src={scene.thumbnail ?? loaded} missing="film" />
        {source && (
          <p className="sb-detail-pack">
            <LobbyIcon name="film" size={16} /> {source}
          </p>
        )}
        <h3 className="sb-detail-title">{scene.title}</h3>
        <ul className="sb-stats" aria-label="About this scene">
          <li>
            <LobbyIcon name="clock" size={15} /> {formatClock(scene.durationMs / 1000)}
          </li>
          <li>
            <LobbyIcon name="people" size={15} /> {plural(scene.roles, "role")}
          </li>
          <li>{plural(scene.lines, "line")}</li>
          <li>{formatSize(scene.bytes)}</li>
        </ul>
        <div className="sb-detail-actions">
          {game && (
            <Button
              variant={game.added ? "ghost" : "mint"}
              icon={game.added ? "close" : "plus"}
              className={`sb-detail-add${blocked ? " is-blocked" : ""}${shaking ? " is-shaking" : ""}`}
              clickSound={false}
              disabled={game.busy}
              // Greyed when the game is full, but pressing it still shakes it, like the tiles' buttons.
              aria-disabled={blocked || undefined}
              title={blocked ? `The game is full: ${MAX_SCENES} scenes at most. Take one out to add another.` : undefined}
              onClick={() => {
                if (blocked) setShaking(true)
                game.onToggle()
              }}
              onAnimationEnd={() => setShaking(false)}
            >
              {game.added ? "Remove from game" : game.busy ? "Adding..." : "Add to game"}
            </Button>
          )}
          {get && !(game && get.state.state === "get") && <GetAction get={get.state} onGet={get.onGet} />}
        </div>
      </div>

      <div className="sb-detail-side">
        {(kept || scene.source === "room") && <LibraryFacts scene={scene} kept={kept !== undefined} owners={owners} />}
        <section className="sb-panel" aria-label="Roles">
          <h4 className="sb-panel-title">Roles</h4>
          {shown.state === "ready" ? (
            <Roles details={shown.details} />
          ) : shown.state === "unknown" ? (
            <p className="sb-panel-note">{plural(scene.roles, "role")}, {plural(scene.lines, "line")}. Get it to see who says what.</p>
          ) : shown.state === "loading" ? (
            <p className="sb-panel-note" role="status">
              Loading roles...
            </p>
          ) : (
            <Failed onRetry={retry} />
          )}
        </section>
        <section className="sb-panel" aria-label="Licence">
          <h4 className="sb-panel-title">Licence</h4>
          {shown.state === "ready" ? (
            <Licence details={shown.details} own={scene.source === "mine"} />
          ) : shown.state === "unknown" ? (
            <p className="sb-panel-note">{scene.licence ? LICENCES[scene.licence].name : "No licence recorded."}</p>
          ) : shown.state === "loading" ? (
            <p className="sb-panel-note">Loading...</p>
          ) : (
            <Failed onRetry={retry} />
          )}
        </section>
      </div>
    </article>
  )
}

/** Getting someone else's scene, in its details. (The host's Add to game gets it too, so the host sees this once it's on its way.) */
function GetAction({ get, onGet }: { get: GetButtonState; onGet: () => void }) {
  if (get.state === "have") {
    return (
      <p className="sb-detail-state">
        <Icon name="check" size={18} /> In your scenes
      </p>
    )
  }
  if (get.state === "queued" || get.state === "getting") {
    return (
      <p className="sb-detail-state" role="status">
        <LobbyIcon name="ask" size={18} /> {get.state === "getting" ? `Saving... ${Math.round(get.percent)}%` : "Saving next..."}
      </p>
    )
  }
  return (
    <>
      <Button variant="mint" className="sb-detail-add" onClick={onGet}>
        <LobbyIcon name="ask" size={18} /> {get.state === "failed" ? "Try again" : "Save to library"}
      </Button>
      <p className="sb-detail-note">{get.state === "failed" ? "It didn't come through." : "It isn't in your library yet. Saving keeps it in this browser."}</p>
    </>
  )
}

/** What the library knows about a scene, and what to do with it. */
function LibraryFacts({ scene, kept, owners }: { scene: BrowserScene; kept: boolean; owners: string | null }) {
  const ui = useLibraryUi()
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const via = viaLabel(scene)
  const quality = scene.quality ? VIDEO_QUALITIES[scene.quality].label : "Unknown"

  async function download() {
    const library = ui?.hub.getView().library
    if (!library) return
    setSaving(true)
    setNote(null)
    try {
      saveScenePackage(await library.loadPackage(scene.sceneHash))
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't read it from your browser's storage.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="sb-panel sb-facts" aria-label={kept ? "In your scenes" : `${owners ?? "Someone's"} scene`}>
      <h4 className="sb-panel-title">{kept ? "In your scenes" : `${owners ?? "Someone's"} scene`}</h4>
      <dl className="sb-facts-list">
        <dt>Size</dt>
        <dd>{formatSize(scene.bytes)}</dd>
        <dt>Quality</dt>
        <dd>{quality}</dd>
        {kept && (
          <>
            <dt>Added</dt>
            <dd>{formatDate(scene.addedAt)}</dd>
          </>
        )}
        <dt>Modified</dt>
        <dd>{formatDate(scene.modifiedAt)}</dd>
        {via && (
          <>
            <dt>From</dt>
            <dd>{via}</dd>
          </>
        )}
      </dl>
      {kept &&
        (confirming ? (
          <div className="sb-facts-confirm" role="alertdialog" aria-label="Remove from your scenes?">
            <p>Remove it from your scenes? It goes from this browser.</p>
            <div className="sb-facts-actions">
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
              <Button variant="red" size="sm" icon="trash" onClick={() => void ui?.hub.remove([scene.sceneHash])}>
                Remove
              </Button>
            </div>
          </div>
        ) : (
          <div className="sb-facts-actions">
            <Button variant="ghost" size="sm" icon="download" disabled={saving} onClick={() => void download()}>
              {saving ? "Saving..." : `Download ${DUBBL_EXTENSION}`}
            </Button>
            <Button variant="ghost" size="sm" icon="trash" className="sb-facts-remove" onClick={() => setConfirming(true)}>
              Remove
            </Button>
          </div>
        ))}
      {note && (
        <p className="sb-panel-note" role="alert">
          {note}
        </p>
      )}
    </section>
  )
}

function Roles({ details }: { details: SceneDetails }) {
  const most = Math.max(1, ...details.roles.map((r) => r.lines))
  return (
    <ul className="sb-roles">
      {details.roles.map((role) => (
        <li key={role.id} className="sb-role">
          <span className="sb-role-name">{role.name}</span>
          <span className="sb-role-lines">{plural(role.lines, "line")}</span>
          <span className="sb-role-bar" aria-hidden="true">
            <span style={{ width: `${(role.lines / most) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  )
}

function Licence({ details, own }: { details: SceneDetails; own: boolean }) {
  const { rights } = details
  if (!rights) return <p className="sb-panel-note">{own ? "A scene of your own, with no licence recorded." : "No licence recorded."}</p>
  const licence = LICENCES[rights.licence]
  return (
    <div className="sb-licence">
      <a className="sb-licence-name" href={licence.url} target="_blank" rel="noreferrer">
        {licence.name}
      </a>
      <p>
        From{" "}
        <a href={rights.sourceUrl} target="_blank" rel="noreferrer">
          {rights.title}
        </a>
      </p>
      {rights.attribution && <p className="sb-licence-credit">{rights.attribution}</p>}
      {licenceTerms(licence).map((term) => (
        <p key={term}>{term}</p>
      ))}
    </div>
  )
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="sb-panel-note" role="alert">
      <span>Couldn&apos;t load this.</span>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}
