import { useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { AnimatePresence, Reorder, useDragControls } from "motion/react"
import { MAX_SCENES, sceneStatusOf, votesBy, votesLeft, type GameState, type Player, sceneSourceTitle, type SceneManifest, type ScenePackage, type SelectedScene } from "@dubbltake/shared"
import type { ImportJob, LibraryHub } from "../../library/library-hub"
import { useHubView, useLibraryUi } from "../../library/library-ui"
import { playSfx } from "../../sfx/sfx"
import { Button, CHIP_SPRING, Icon } from "../../ui"
import { AddSceneRow, VoteSceneRow } from "./AddSceneRow"
import { EmptyScenes } from "./EmptyScenes"
import { SceneThumb } from "./SceneThumb"
import { SceneBrowser, type SceneBrowserActions } from "./browser/SceneBrowser"
import { thumbnailUrl } from "./thumbnail-url"
import { sceneSource } from "../scene-source"
import { LobbyIcon, type LobbyIconName } from "./lobby-icons"
import { moveItem, plural, sceneSummary } from "./lobby-model"
import { useScenePicker, type ScenePicker } from "./use-scene-picker"

export interface SceneListProps {
  state: GameState
  own: Player | undefined
  /** Scenes this browser has, for saving a copy. */
  local: ReadonlyMap<string, ScenePackage>
  /** Each scene's thumbnail this browser has, by scene hash (ClientView.thumbnails). */
  thumbnails: ReadonlyMap<string, Uint8Array>
  /** Each scene's manifest, once this browser has it (ClientView.manifests): for the film it's from and its rights record. */
  manifests: ReadonlyMap<string, SceneManifest>
  /** Host only: replaces the whole list (adding, removing and reordering are all one change). */
  onChange: ((scenes: SelectedScene[]) => void) | null
  /** Host only: adds a scene, read and checked, to the end of the list. */
  onAddScene?: (pkg: ScenePackage) => void
  /** Clients only: tries failed downloads again. */
  onRetry?: () => void
  /** What the Scene Browser (the "Scene library") shows: public scenes for everyone, and the host's adds. */
  sceneBrowser?: SceneBrowserActions
  /** Players only: votes for a scene in the Scene library, or takes the vote back (scene-votes.ts). */
  onVoteScene?: (sceneHash: string, vote: boolean) => void
}

/**
 * The game's scenes, one per round, in order. A stack of outlined tiles that
 * scrolls on its own, so the rest of the lobby stays put; "+ Add scene" sticks
 * to its bottom. With no scenes, a friendly empty state takes the list's place.
 * The host can add, reorder (by dragging a scene's round number) and remove
 * scenes, and drop.dubbl files on the list (they go into the host's own scenes
 * too); everyone else watches it change live. Who's still downloading is said
 * by the Start button, to the host only. Everyone opens the Scene library from
 * the heading.
 */
export function SceneList({ state, own, local, thumbnails, manifests, onChange, onAddScene, onRetry, sceneBrowser, onVoteScene }: SceneListProps) {
  const scenes = state.settings.scenes
  const room = MAX_SCENES - scenes.length
  const picker = useScenePicker(onAddScene ?? (() => {}), room)
  const drop = useFileDrop(onAddScene ? picker : null)
  const isHost = own?.isHost ?? false
  const hostName = state.players.find((p) => p.isHost)?.name ?? "The host"
  const [browsing, setBrowsing] = useState(false)
  const ui = useLibraryUi()
  const library = useHubView(ui?.hub)
  const game = isHost && sceneBrowser?.addPublic && sceneBrowser.addOwn ? { addPublic: sceneBrowser.addPublic, addOwn: sceneBrowser.addOwn } : null
  const openBrowser = game && ui ? () => setBrowsing(true) : undefined
  // Everyone opens it from the Scenes heading; players browse, look after their own scenes and get other people's, but only the host picks.
  const openLibrary = sceneBrowser && ui ? () => setBrowsing(true) : undefined
  const note = useLibraryNote(library.importJob, ui?.hub)
  // Players vote for scenes they'd like in the Scene library; the list offers the way in.
  const canVote = !isHost && own !== undefined && onVoteScene !== undefined

  return (
    <section className="lb-scenes" aria-label="Scenes">
      <div className="lb-scenes-head">
        <span className="lb-scenes-title">
          <span className="lb-label">Scenes</span>
          {scenes.length > 0 && (
            <span className="lb-scenes-count" aria-label={`${scenes.length} of ${MAX_SCENES} scenes`}>
              {scenes.length}/{MAX_SCENES}
            </span>
          )}
        </span>
        {openLibrary && (
          <button
            type="button"
            className="lb-library-link"
            onClick={() => {
              playSfx("clack")
              openLibrary()
            }}
          >
            <LobbyIcon name="library" size={16} /> Scene library
          </button>
        )}
      </div>
      <div className={`lb-scenes-drop${drop.over ? " is-drop" : ""}`} {...drop.handlers}>
        {scenes.length === 0 ? (
          <EmptyScenes picker={onAddScene ? picker : null} hostName={hostName} onAdd={openBrowser} onVote={canVote ? openLibrary : undefined} />
        ) : (
          <SceneRows
            scenes={scenes}
            canEdit={onChange !== null}
            onChange={(list) => onChange?.(list)}
            row={(scene, _i, handle) => (
              <SceneRow
                scene={scene}
                handle={handle}
                pkg={local.get(scene.sceneHash)}
                saved={library.library?.has(scene.sceneHash) ?? null}
                onSave={ui ? (pkg) => void ui.hub.keep(pkg) : undefined}
                thumbnail={thumbnails.get(scene.sceneHash)}
                manifest={manifests.get(scene.sceneHash)}
                failed={!isHost && own !== undefined && sceneStatusOf(own, scene.sceneHash).state === "failed"}
                onRetry={onRetry}
                onRemove={onChange && (() => onChange(scenes.filter((s) => s.sceneHash !== scene.sceneHash)))}
              />
            )}
            after={
              openBrowser && room > 0 ? (
                <AddSceneRow picker={picker} onAdd={openBrowser} />
              ) : canVote && openLibrary && own ? (
                <VoteSceneRow left={votesLeft(state.sceneVotes, own.id)} onOpen={openLibrary} />
              ) : null
            }
          />
        )}
        {drop.over && <div className="lb-drop-hint">{room > 0 ? "Drop to add" : `${MAX_SCENES} scenes max`}</div>}
      </div>
      {picker.error && (
        <p className="lb-error" role="alert">
          {picker.error}
        </p>
      )}
      {browsing && ui && sceneBrowser && (
        <SceneBrowser
          actions={sceneBrowser}
          game={
            game
              ? {
                  ...game,
                  chosen: scenes.map((s) => s.sceneHash),
                  room,
                  onRemove: (hash) => onChange?.(scenes.filter((s) => s.sceneHash !== hash)),
                }
              : undefined
          }
          inGame={scenes.map((s) => s.sceneHash)}
          local={local}
          players={state.players}
          votes={{
            byScene: state.sceneVotes,
            mine:
              own && !own.isHost && onVoteScene
                ? {
                    left: votesLeft(state.sceneVotes, own.id),
                    voted: new Set(votesBy(state.sceneVotes, own.id)),
                    onVote: onVoteScene,
                  }
                : null,
          }}
          seed={state.players.find((p) => p.isHost)?.id}
          onDone={() => setBrowsing(false)}
        />
      )}
      {note && (
        <p className="lb-muted lb-notice" role="status">
          {note}
        </p>
      )}
      {picker.notice && (
        <p className="lb-muted lb-notice" role="status">
          {picker.notice}
        </p>
      )}
    </section>
  )
}

/**
 * The scene list, which the host reorders by dragging a scene by its
 * round number (mouse or touch), or with the arrow keys on it. The order
 * is sent once, when the drag ends, not on every step.
 */
function SceneRows({
  scenes,
  canEdit,
  onChange,
  row,
  after,
}: {
  scenes: SelectedScene[]
  canEdit: boolean
  onChange: (scenes: SelectedScene[]) => void
  row: (scene: SelectedScene, index: number, handle: ReactNode) => ReactNode
  after: ReactNode
}) {
  // The order while dragging, and after, until the game's order catches up; otherwise the game's.
  const [draft, setDraft] = useState<SelectedScene[] | null>(null)
  const [sent, setSent] = useState<SelectedScene[] | null>(null)
  if (sent && sent !== scenes) {
    // The game's list changed (the move arrived, or something else did): show it.
    setSent(null)
    setDraft(null)
  }
  const shown = draft ?? scenes
  // The drag's end handler can outlive a render, so it reads the latest order from here.
  const latest = useRef({ draft, scenes, onChange })
  latest.current = { draft, scenes, onChange }
  const commit = () => {
    const { draft: moved, scenes: before, onChange: send } = latest.current
    if (moved && moved.some((s, i) => s.sceneHash !== before[i]?.sceneHash)) {
      setSent(before)
      send(moved)
    } else setDraft(null)
  }
  return (
    <Reorder.Group as="ol" axis="y" className="lb-list" values={shown} onReorder={(list) => {
        latest.current.draft = list
        setDraft(list)
      }}>
      <AnimatePresence initial={false}>
        {shown.map((scene, i) => (
          <DraggableRow key={scene.sceneHash} scene={scene} canEdit={canEdit} onDragEnd={commit}>
            {(handle) =>
              row(
                scene,
                i,
                canEdit ? (
                  <button
                    type="button"
                    className="lb-scene-num lb-scene-handle"
                    aria-label={`Round ${i + 1}: drag, or use the arrow keys, to move it`}
                    onPointerDown={handle}
                    onKeyDown={(e) => {
                      const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1
                      if (to < 0 || to >= scenes.length) return
                      e.preventDefault()
                      playSfx("clack")
                      onChange(moveItem(scenes, i, to))
                    }}
                  >
                    <LobbyIcon name="grip" size={14} />
                    {i + 1}
                  </button>
                ) : (
                  <span className="lb-scene-num" aria-label={`Round ${i + 1}`}>
                    {i + 1}
                  </span>
                ),
              )
            }
          </DraggableRow>
        ))}
      </AnimatePresence>
      {after}
    </Reorder.Group>
  )
}

/** One draggable scene: only its handle starts a drag, so the list still scrolls by touch. */
function DraggableRow({
  scene,
  canEdit,
  onDragEnd,
  children,
}: {
  scene: SelectedScene
  canEdit: boolean
  onDragEnd: () => void
  children: (handle: (e: ReactPointerEvent) => void) => ReactNode
}) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      value={scene}
      dragListener={false}
      dragControls={controls}
      drag={canEdit ? "y" : false}
      onDragEnd={onDragEnd}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={CHIP_SPRING}
      whileDrag={{ scale: 1.02, zIndex: 2 }}
      className="lb-scene"
    >
      {children((e) => {
        playSfx("clack")
        controls.start(e)
      })}
    </Reorder.Item>
  )
}

/**
 * One scene and round: the round number (the host's drag handle), the
 * picture filling the row's height with its role count and length on it,
 * and the film over the scene's name. Down the
 * right edge: where it's from (SceneSource), which for a custom scene is
 * also Save to your scenes; then Remove for the host, or Retry for a
 * player whose download failed.
 */
function SceneRow({
  scene,
  handle,
  pkg,
  saved,
  onSave,
  thumbnail,
  manifest,
  failed,
  onRetry,
  onRemove,
}: {
  scene: SelectedScene
  /** The round number: the host's drag handle, or just the number. */
  handle: ReactNode
  /** This browser's copy, once it has one: what Save keeps. */
  pkg: ScenePackage | undefined
  /** Whether it's in this browser's scenes; null while the library opens. */
  saved: boolean | null
  onSave?: (pkg: ScenePackage) => void
  thumbnail: Uint8Array | undefined
  manifest: SceneManifest | undefined
  /** Whether this player's download of it failed. */
  failed: boolean
  onRetry?: () => void
  onRemove: (() => void) | null
}) {
  const { length } = sceneSummary(scene)
  const source = sceneSource(scene.title, manifest && sceneSourceTitle(manifest))
  return (
    <>
      {handle}
      {/* The picture the row's full height, with the scene's role count and length on it, like the Scene library's cards. */}
      <span className="lb-scene-pic">
        <SceneThumb className="lb-scene-thumb" src={thumbnailUrl(thumbnail)} />
        <span className="lb-scene-badges" role="img" aria-label={`${plural(scene.roles.length, "role")}, ${length}`}>
          <span className="lb-scene-badge">
            <LobbyIcon name="people" size={12} /> {scene.roles.length}
          </span>
          <span className="lb-scene-badge">{length}</span>
        </span>
      </span>
      <span className="lb-scene-body">
        <span className="lb-scene-title">
          {source && <span className="lb-scene-source">{source}</span>}
          <span className="lb-scene-name">{scene.title}</span>
        </span>
      </span>
      <span className="lb-scene-tools">
        <SceneOrigin title={scene.title} starter={scene.origin === "starter"} saved={saved} canSave={pkg !== undefined && onSave !== undefined} onSave={() => pkg && onSave?.(pkg)} />
        {failed && onRetry && <MiniButton icon="retry" label="Download failed: try again" variant="red" onClick={onRetry} />}
        {onRemove && <MiniButton icon="trash" label="Remove from the game" danger onClick={onRemove} />}
      </span>
    </>
  )
}

/** How long the "Saved" cover stays after the pointer leaves, or after a tap on a touch screen. */
const SAVED_LINGER_MS = 900

/**
 * Where a scene is from, as an icon and a label: the starter pack (a box on
 * Butter, "Starter Pack"), or a custom scene (the pencil and ruler,
 * "Custom scene"), Red with "(unsaved)" until it's in this player's
 * library (Red means you don't have it) and Mint with "(saved)" once it is. Hovering an unsaved one raises a Mint "Save to your library"
 * cover over the cell; pressing it saves the scene (from the copy
 * downloaded for the game) and the cover says "Saved", then drops away a
 * moment after the pointer leaves, leaving the Mint "Custom scene". On a
 * touch screen, a tap saves straight away, with the same "Saved".
 */
function SceneOrigin({ title, starter, saved, canSave, onSave }: { title: string; starter: boolean; saved: boolean | null; canSave: boolean; onSave: () => void }) {
  const [hover, setHover] = useState(false)
  const [phase, setPhase] = useState<"idle" | "saving" | "done">("idle")
  const leave = useRef<number | null>(null)
  /** A save was asked for here and hasn't landed yet (it may wait on the version prompt). */
  const asked = useRef(false)
  const hovering = useRef(false)
  hovering.current = hover
  useEffect(() => () => window.clearTimeout(leave.current ?? undefined), [])
  // The save landed: say "Saved", however long it took, then let it go (at once if the pointer has left).
  useEffect(() => {
    if (!saved || !asked.current) return
    asked.current = false
    playSfx("vote-land")
    setPhase("done")
    if (!hovering.current) {
      window.clearTimeout(leave.current ?? undefined)
      leave.current = window.setTimeout(() => setPhase("idle"), SAVED_LINGER_MS + 400)
    }
  }, [saved])

  if (starter) {
    return (
      <span className="lb-origin is-starter" role="img" aria-label="From the starter pack">
        <LobbyIcon name="box" size={18} />
        <span className="lb-origin-word">Starter Pack</span>
      </span>
    )
  }

  const covered = phase !== "idle" || (hover && !saved && canSave)
  const fadeOut = (after: number) => {
    window.clearTimeout(leave.current ?? undefined)
    // Back to the plain cell, Mint if it saved, white if saving was called off (e.g. at the version prompt).
    leave.current = window.setTimeout(() => setPhase("idle"), after)
  }
  return (
    <button
      type="button"
      className={`lb-origin is-custom${saved ? " is-saved" : ""}${covered ? " is-covered" : ""}`}
      aria-label={saved ? `Custom scene, saved to your library` : canSave ? `Custom scene: save ${title} to your library` : `Custom scene: it can be saved to your library once it's downloaded`}
      aria-disabled={saved || !canSave || undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return
        setHover(false)
        if (phase !== "idle") fadeOut(SAVED_LINGER_MS)
      }}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      onClick={(e) => {
        if (saved || !canSave || phase !== "idle") return
        playSfx("clack")
        asked.current = true
        setPhase("saving")
        onSave()
        // No hover to leave on a touch screen (or from the keyboard): the cover goes by itself.
        if (e.nativeEvent instanceof PointerEvent ? e.nativeEvent.pointerType !== "mouse" : true) fadeOut(SAVED_LINGER_MS + 400)
      }}
    >
      <Icon name="custom" size={20} />
      <span className="lb-origin-word">
        Custom scene
        <span className="lb-origin-note">{saved ? "(saved)" : "(unsaved)"}</span>
      </span>
      <span className="lb-origin-cover" aria-hidden="true">
        {phase === "idle" ? (
          <>
            <LobbyIcon name="save" size={18} />
            <span>Save to your library</span>
          </>
        ) : (
          <>
            <span className="lb-origin-tick">
              <Icon name="check" size={16} />
            </span>
            <span>{phase === "done" ? "Saved" : "Saving..."}</span>
          </>
        )}
      </span>
    </button>
  )
}

function MiniButton({
  icon,
  label,
  disabled,
  danger,
  variant = "ghost",
  onClick,
}: {
  icon: LobbyIconName
  label: string
  disabled?: boolean
  danger?: boolean
  variant?: "ghost" | "red"
  onClick: () => void
}) {
  return (
    <Button
      variant={variant}
      size="sm"
      clickSound={false}
      className={`dt-icon-btn lb-mini lb-mini--${icon}${danger ? " is-danger" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => {
        playSfx("clack")
        onClick()
      }}
    >
      <LobbyIcon name={icon} size={15} />
    </Button>
  )
}

/**
 * Lets the host drop .dubbl files onto the list. At the cap the drop is
 * still caught (so the browser doesn't open the file), and the picker
 * notes that nothing fit.
 */
function useFileDrop(picker: ScenePicker | null) {
  const [over, setOver] = useState(false)
  if (!picker) return { over: false, handlers: {} }
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(true)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        void picker.pickFiles([...e.dataTransfer.files])
      },
    },
  }
}

/** What the last import or keep did ("2 scenes added..."), for a few seconds. */
function useLibraryNote(job: ImportJob | null, hub: LibraryHub | undefined): string | null {
  useEffect(() => {
    if (job?.state !== "done" || !hub) return
    const timer = window.setTimeout(() => hub.dismissImport(), 6000)
    return () => window.clearTimeout(timer)
  }, [job, hub])
  return job?.state === "done" ? job.note : null
}
