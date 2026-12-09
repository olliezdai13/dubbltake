import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { useTrackOnMount } from "../../../analytics/hooks"
import { type AvatarSpec, type Catalog, type RecContext, type RoomScene, type SceneManifest, type ScenePackage } from "@dubbltake/shared"
import { getScenes, useHubView, useLibraryUi, useRoomView } from "../../../library/library-ui"
import { playedLabel, useRecentScenes } from "../../../library/recent-scenes"
import { playSfx } from "../../../sfx/sfx"
import { Button, Icon } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { SceneUpload } from "../SceneUpload"
import { AllScenesTools, SceneGrid, SceneSearch } from "./AllScenes"
import { AddButton, BrowserTile, OwnSceneMenu, SaveToLibrary, VoteButton, type GetButtonState, type TileFlag, type Voter } from "./BrowserTile"
import { filterScenes, formatDate, fromCatalog, fromLibrary, fromRoom, isNarrowed, matchesQuery, mergeSources, NO_FILTERS, ownersLabel, sortScenes, type BrowserFilters, type BrowserScene } from "./browser-model"
import { GameTray, VoteBar } from "./GameTray"
import { SceneDetail } from "./SceneDetail"
import { Shelves } from "./Shelves"
import { buildShelves, shelfTitle, type SeeAllShelfId } from "./shelves-model"
import { YourCustomScenes } from "./YourCustomScenes"
import "./scene-browser.css"

/** What the Scene library needs from the starter pack (web/src/starter/). */
export interface SceneBrowserActions {
  getCatalog: () => Promise<Catalog>
  /** Where a thumbnail is on the scenes host, by its sha256. */
  thumbnailUrl: (sha256: string) => string
  /** A public scene's manifest, for its details (roles and licence). */
  getManifest: (sceneHash: string) => Promise<SceneManifest>
  /** The host's: adds a public scene to the room once its manifest is here. */
  addPublic?: (sceneHash: string) => Promise<void>
  /** The host's: adds a scene from their own scenes (their library) to the game. Rejects if it can't be read. */
  addOwn?: (sceneHash: string) => Promise<void>
}

/** The host's part: what's in the game, and changing it. */
export interface SceneBrowserGame {
  addPublic: (sceneHash: string) => Promise<void>
  addOwn: (sceneHash: string) => Promise<void>
  /** Scene hashes in the game, round 1 first. */
  chosen: readonly string[]
  /** Scene slots left under MAX_SCENES. */
  room: number
  /** Takes a scene out of the game's list. */
  onRemove: (sceneHash: string) => void
}

/** Scene votes in a room (scene-votes.ts). */
export interface SceneBrowserVotes {
  /** Who voted for what, by scene hash. */
  byScene: Readonly<Record<string, readonly string[]>>
  /** This player's own voting. Null for the host, who picks instead. */
  mine: { left: number; voted: ReadonlySet<string>; onVote: (sceneHash: string, vote: boolean) => void } | null
}

/** Where the library is: the shelves, Other players' scenes' See all, All scenes, or Your custom scenes. */
export type BrowserView = { kind: "shelves" } | { kind: "shelf"; id: SeeAllShelfId } | { kind: "all" } | { kind: "yours" }

const NONE: readonly string[] = []
const SHELVES: BrowserView = { kind: "shelves" }

/** How long Refreshing shows when the player count changes: long enough to read as deliberate. */
const REFRESH_MS = 700

type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; catalog: Catalog }

export interface SceneBrowserProps {
  /** Public scenes. */
  actions: SceneBrowserActions
  /** The host's game: the library picks scenes for it. Players browse, vote and get scenes, but don't pick. */
  game?: SceneBrowserGame
  /** Scene hashes in the game, for everyone's In the game marks. The host's game.chosen when it's given. */
  inGame?: readonly string[]
  /** Everyone in the room: how many there are for the recommendations, and who voted. Empty outside a room. */
  players: readonly { id: string; name: string; avatar?: AvatarSpec }[]
  votes?: SceneBrowserVotes
  /** The game's scenes this browser has already downloaded, by hash: getting one of them keeps this copy instead of downloading it again. */
  local?: ReadonlyMap<string, ScenePackage>
  /** Seeds the recommendations' small shuffle, so it holds still in a room: the room code. */
  seed?: string
  onDone: () => void
  /** Where it opens: Your custom scenes from the landing page, or the mocks part-way through. */
  initial?: { view?: BrowserView; detail?: string }
}

/**
 * The Scene library: every scene there is, public (the starter pack), this
 * browser's own and other players', as shelves that swipe sideways: Players'
 * votes, Good for N players, Short, quick scenes, Your custom scenes and Other
 * players' scenes. Other players' scenes' See all shows all of them; the
 * recommendation shelves have none, so "Browse all N scenes" and the header's
 * All scenes are the one way to see everything, with search, filters and
 * sorting. Your custom scenes' See all is where they're looked after
 * (YourCustomScenes).
 *
 * The host picks the game's scenes here, into the "In the game" tray along the
 * bottom. Players vote instead, with what they have left along the bottom.
 * Someone else's scene has Get. A tile opens its details in place. Files
 * dropped anywhere are added to your scenes. Done, Escape or a click outside
 * closes it; Escape backs out of a page first.
 */
export function SceneBrowser({ actions, game, inGame, players, votes, local, seed = "", onDone, initial }: SceneBrowserProps) {
  const ui = useLibraryUi()
  const hub = useHubView(ui?.hub)
  const roomView = useRoomView(ui?.room)
  const recent = useRecentScenes()
  const isHost = game !== undefined
  const order = game?.chosen ?? inGame ?? NONE
  const room = game?.room ?? 0
  const inRoom = players.length > 0
  const names = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players])
  useTrackOnMount("library_opened", { in_room: inRoom, host: isHost })

  const [view, setView] = useState<BrowserView>(initial?.view ?? SHELVES)
  const [load, setLoad] = useState<Load>({ state: "loading" })
  const [attempt, setAttempt] = useState(0)
  const [filters, setFilters] = useState<BrowserFilters>(NO_FILTERS)
  const [shelfQuery, setShelfQuery] = useState("")
  /** Counts tries to add with the game full: each one shakes the tray's count. */
  const [nudges, setNudges] = useState(0)
  /** Tries to vote with none left: each one makes the vote bar say so. */
  const [voteNudge, setVoteNudge] = useState(0)
  const chosen = useMemo(() => new Set(order), [order])
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set())
  /** Other players' scenes the host added, waiting to be got before they go in. */
  const [pendingAdds, setPendingAdds] = useState<ReadonlySet<string>>(new Set())
  const [toast, setToast] = useState<string | null>(null)
  const [opened, setDetail] = useState<BrowserScene | null>(null)
  /** Opening on a scene's details (the mocks): shown once that scene is listed, until the player goes back. */
  const [openAt, setOpenAt] = useState(initial?.detail ?? null)
  const [dropping, setDropping] = useState(false)
  const refreshing = useRefreshing(players, view.kind === "shelves")

  const { getCatalog } = actions
  useEffect(() => {
    let current = true
    getCatalog().then(
      (catalog) => current && setLoad({ state: "ready", catalog }),
      () => current && setLoad({ state: "failed" }),
    )
    return () => {
      current = false
    }
  }, [getCatalog, attempt])

  const { thumbnailUrl } = actions
  const mine = useMemo(() => hub.scenes.map(fromLibrary), [hub.scenes])
  const mineHashes = useMemo(() => new Set(mine.map((s) => s.sceneHash)), [mine])
  const publicScenes = useMemo(() => (load.state === "ready" ? load.catalog.scenes.map((entry) => fromCatalog(entry, thumbnailUrl)) : []), [load, thumbnailUrl])
  const roomScenes = useMemo(() => (roomView.scenes ?? []).map(fromRoom), [roomView.scenes])
  // Every scene once: one you have shows as yours, a public one as public.
  const all = useMemo(() => mergeSources(mine, publicScenes, roomScenes), [mine, publicScenes, roomScenes])
  const byHash = useMemo(() => new Map(all.map((s) => [s.sceneHash, s])), [all])
  const ctx: RecContext = useMemo(() => ({ players: players.length, recent: recent.hashes, seed }), [players.length, recent.hashes, seed])
  const voteMap = votes?.byScene ?? {}
  const shelves = useMemo(() => buildShelves({ all, votes: voteMap, ctx, inRoom }), [all, voteMap, ctx, inRoom])
  // Two versions of one scene listed together are told apart by when each was made.
  const versioned = useMemo(() => {
    const seen = new Map<string, number>()
    for (const s of all) if (s.id) seen.set(s.id, (seen.get(s.id) ?? 0) + 1)
    return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id))
  }, [all])
  const loadingPublic = load.state === "loading"

  // A library scene removed while its details are open goes back to the list, for good.
  const wanted = opened ?? (openAt ? (byHash.get(openAt) ?? null) : null)
  // Someone else's scene got while its details are open turns into yours there.
  const detail = wanted ? (mine.find((s) => s.sceneHash === wanted.sceneHash) ?? (wanted.source === "mine" ? null : wanted)) : null
  if (wanted && !detail) {
    setDetail(null)
    setOpenAt(null)
  }

  /** Adds a scene, or takes it out if it's in the game already. */
  function toggle(scene: BrowserScene) {
    if (!game) return
    if (!chosen.has(scene.sceneHash)) {
      // Full: the button shakes (BrowserTile), and so does the tray's count, which says why.
      if (room <= 0) return setNudges((n) => n + 1)
      // Another player's scene is got first, then added once it's here (the effect below).
      if (scene.source === "room") {
        setPendingAdds((prev) => new Set(prev).add(scene.sceneHash))
        if (getStateOf(scene).state !== "queued" && getStateOf(scene).state !== "getting") get([scene])
        return
      }
      return void add(scene)
    }
    playSfx("clack")
    game.onRemove(scene.sceneHash)
  }

  async function add(scene: BrowserScene) {
    if (!game) return
    playSfx("clack")
    setAdding((prev) => new Set(prev).add(scene.sceneHash))
    try {
      if (scene.source === "public") await game.addPublic(scene.sceneHash)
      else await game.addOwn(scene.sceneHash)
    } catch {
      setToast(`Couldn't add "${scene.title}". Try again.`)
    } finally {
      setAdding((prev) => {
        const next = new Set(prev)
        next.delete(scene.sceneHash)
        return next
      })
    }
  }

  // --- Getting other people's scenes ---

  function getStateOf(scene: BrowserScene): GetButtonState {
    if (mineHashes.has(scene.sceneHash)) return { state: "have" }
    const g = roomView.gets[scene.sceneHash]
    if (!g) return { state: "get" }
    if (g.state === "getting") return { state: "getting", percent: g.total ? (100 * g.received) / g.total : 0 }
    return { state: g.state }
  }

  /** Gets other people's scenes into this browser's. */
  function get(scenes: readonly BrowserScene[]) {
    if (!ui) return
    playSfx("clack")
    // One already downloaded for the game is kept from that copy, with nothing sent again.
    const here = scenes.flatMap((s) => {
      const pkg = local?.get(s.sceneHash)
      return pkg ? [pkg] : []
    })
    for (const pkg of here) void ui.hub.keep(pkg)
    const infos: RoomScene[] = (roomView.scenes ?? []).filter((s) => scenes.some((b) => b.sceneHash === s.sceneHash) && !local?.has(s.sceneHash))
    const owners = new Set(infos.map((s) => s.owners[0]))
    const from = owners.size === 1 ? (names.get([...owners][0]) ?? "the room") : "the room"
    void getScenes(ui, infos, from)
  }

  // A custom scene removed from this browser while it's in the game comes out of the game too
  // (unless it's a public scene, which stays playable from the starter pack).
  const hadMine = useRef(mineHashes)
  useEffect(() => {
    const before = hadMine.current
    hadMine.current = mineHashes
    if (!game) return
    const publicHashes = new Set(publicScenes.map((s) => s.sceneHash))
    for (const hash of before) {
      if (!mineHashes.has(hash) && chosen.has(hash) && !publicHashes.has(hash)) game.onRemove(hash)
    }
  }, [mineHashes, chosen, game, publicScenes])

  // A scene the host added from another player goes in once it's been got, or is let go if getting it failed.
  useEffect(() => {
    if (pendingAdds.size === 0) return
    const done = [...pendingAdds].filter((hash) => mineHashes.has(hash) || roomView.gets[hash]?.state === "failed")
    if (done.length === 0) return
    setPendingAdds((prev) => new Set([...prev].filter((h) => !done.includes(h))))
    for (const hash of done) {
      const got = mine.find((s) => s.sceneHash === hash)
      if (got && room > 0) void add(got)
      else if (!got) setToast("Couldn't get that scene. Try again.")
    }
  }, [pendingAdds, mineHashes, mine, roomView.gets])

  const coming = Object.values(roomView.gets).filter((g) => g.state === "queued" || g.state === "getting").length
  const others = all.filter((s) => s.source === "room")
  const missing = others.filter((s) => getStateOf(s).state === "get" || getStateOf(s).state === "failed")

  // --- Adding files ---

  async function addFiles(files: readonly File[]) {
    if (!ui || files.length === 0) return
    setToast(null)
    await ui.hub.importFiles(files)
    setToast(ui.hub.getView().importJob?.note ?? null)
    ui.hub.dismissImport()
  }

  const importing = hub.importJob?.state === "running"
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return
      e.preventDefault()
      setDropping(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return
      e.preventDefault()
      setDropping(false)
      void addFiles([...e.dataTransfer.files])
    },
  }

  // The note goes by itself after a while.
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const titleId = useId()
  const dialog = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  /** Where the list was scrolled to before details opened. */
  const back = useRef<number | null>(null)

  /** What scrolls: the list, or on short screens (sideways phones) the whole library under its header. */
  function scrollBox(): HTMLElement | null {
    const box = scroller.current
    return box && box.scrollHeight > box.clientHeight + 1 ? box : dialog.current
  }

  function go(next: BrowserView) {
    playSfx("clack")
    setShelfQuery("")
    setView(next)
  }
  // A new page, search or filter starts from the top. All scenes puts you in its search where there's a mouse.
  useEffect(() => {
    scrollBox()?.scrollTo({ top: 0 })
    if (view.kind === "all" && window.matchMedia("(pointer: fine)").matches) search.current?.focus()
  }, [view])
  useEffect(() => {
    scrollBox()?.scrollTo({ top: 0 })
  }, [filters])

  function openDetail(scene: BrowserScene) {
    playSfx("clack")
    back.current = scrollBox()?.scrollTop ?? 0
    setDetail(scene)
  }
  function closeDetail() {
    setOpenAt(null)
    setDetail(null)
  }
  // Back from details: the list where it was.
  useEffect(() => {
    if (detail) {
      scroller.current?.scrollTo({ top: 0 })
      dialog.current?.scrollTo({ top: 0 })
      dialog.current?.querySelector<HTMLElement>(".sb-back")?.focus({ preventScroll: true })
      return
    }
    const top = back.current
    const box = scrollBox()
    if (top === null || !box) return
    box.scrollTop = top
    back.current = null
  }, [detail])

  // The latest handlers, so the effect below runs once, not on every render.
  const keys = useRef({ onDone, closeDetail, detail, view })
  useEffect(() => {
    keys.current = { onDone, closeDetail, detail, view }
  })
  // On open: focus moves in, the page behind is inert and doesn't scroll.
  // Escape backs out of details, then a page, then closes. (Dialogs over it, like the version prompt, catch their own Escape first.)
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (keys.current.detail) keys.current.closeDetail()
      else if (keys.current.view.kind !== "shelves") setView(SHELVES)
      else keys.current.onDone()
    }
    document.addEventListener("keydown", onKey)
    const page = document.getElementById("root")
    const wasInert = page?.hasAttribute("inert") ?? false
    page?.setAttribute("inert", "")
    const html = document.documentElement
    const overflow = html.style.overflow
    html.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      if (!wasInert) page?.removeAttribute("inert")
      html.style.overflow = overflow
      if (before?.isConnected) before.focus()
    }
  }, [])

  // --- One scene's card ---

  const flagOf = (scene: BrowserScene): TileFlag => {
    const round = order.indexOf(scene.sceneHash)
    if (round !== -1) return { kind: "in-game", round: round + 1 }
    return hub.fresh.has(scene.sceneHash) && scene.source === "mine" ? { kind: "new" } : null
  }
  const votersOf = (scene: BrowserScene): Voter[] =>
    (voteMap[scene.sceneHash] ?? []).flatMap((id) => {
      const p = players.find((q) => q.id === id)
      return p?.avatar ? [{ id, name: p.name, avatar: p.avatar }] : []
    })
  /** The round button is for the game: the host adds (getting another player's scene first), a player votes. */
  const actionOf = (scene: BrowserScene) => {
    if (isHost) {
      return <AddButton title={scene.title} added={chosen.has(scene.sceneHash)} busy={adding.has(scene.sceneHash) || pendingAdds.has(scene.sceneHash)} full={room <= 0} onToggle={() => toggle(scene)} />
    }
    const mineVotes = votes?.mine
    if (mineVotes) {
      return (
        <VoteButton
          title={scene.title}
          voted={mineVotes.voted.has(scene.sceneHash)}
          left={mineVotes.left}
          onVote={(vote) => mineVotes.onVote(scene.sceneHash, vote)}
          onBlocked={() => setVoteNudge((n) => n + 1)}
        />
      )
    }
    return null
  }
  /** The picture's corner is for your own copy: the ⋯ menu on yours, Get on another player's. */
  const cornerOf = (scene: BrowserScene) => {
    if (scene.source === "mine") return ui ? <OwnSceneMenu sceneHash={scene.sceneHash} title={scene.title} /> : undefined
    if (scene.source === "room") return <SaveToLibrary title={scene.title} get={getStateOf(scene)} onGet={() => get([scene])} />
    return undefined
  }
  /** What a tile says after its film: which version when two are listed, or that getting it failed. */
  const noteOf = (scene: BrowserScene) => {
    const parts = [
      scene.id && versioned.has(scene.id) ? (scene.modifiedAt ? `Made ${formatDate(scene.modifiedAt)}` : "Older version") : null,
      scene.source === "room" && getStateOf(scene).state === "failed" ? "Couldn't get it" : null,
    ].filter(Boolean)
    return parts.length > 0 ? parts.join(" · ") : undefined
  }
  const tile = (scene: BrowserScene) => {
    const at = recent.playedAt[scene.sceneHash]
    return (
      <BrowserTile
        key={scene.sceneHash}
        scene={scene}
        flag={flagOf(scene)}
        action={actionOf(scene)}
        onOpen={() => openDetail(scene)}
        note={noteOf(scene)}
        voters={votersOf(scene)}
        played={at ? playedLabel(at) : undefined}
        myVote={votes?.mine?.voted.has(scene.sceneHash) ?? false}
        menu={cornerOf(scene)}
      />
    )
  }
  const upload = <SceneUpload onFiles={(files) => void addFiles(files)} busy={importing} />
  const getAll =
    coming > 0 ? (
      <button type="button" className="sb-link" onClick={() => ui?.room?.stop()}>
        Stop saving
      </button>
    ) : missing.length > 0 ? (
      <button type="button" className="sb-link" onClick={() => get(missing)}>
        Save all to library
      </button>
    ) : null

  // --- Pages ---

  const pageTitle = view.kind === "all" ? "All scenes" : view.kind === "yours" ? "Your custom scenes" : view.kind === "shelf" ? shelfTitle(view.id, players.length) : "Scene library"

  function page() {
    if (detail) {
      return (
        <SceneDetail
          scene={detail}
          getManifest={actions.getManifest}
          owners={detail.owners && ownersLabel(detail.owners, names)}
          game={isHost ? { added: chosen.has(detail.sceneHash), busy: adding.has(detail.sceneHash) || pendingAdds.has(detail.sceneHash), full: room <= 0, onToggle: () => toggle(detail) } : null}
          get={detail.source === "room" ? { state: getStateOf(detail), onGet: () => get([detail]) } : null}
        />
      )
    }
    if (view.kind === "yours") return <YourCustomScenes scenes={shelves.find((s) => s.id === "yours")?.scenes ?? []} tile={tile} upload={upload} />
    if (view.kind === "all") {
      const shown = sortScenes(filterScenes(all, filters, players.length), filters.sort, ctx)
      return (
        <>
          <AllScenesTools filters={filters} onChange={setFilters} players={players.length} count={all.length} searchRef={search} />
          <SceneGrid empty={isNarrowed(filters) ? "No scenes match." : "No scenes yet."} onClear={isNarrowed(filters) ? () => setFilters({ ...NO_FILTERS, sort: filters.sort }) : undefined}>
            {shown.map(tile)}
          </SceneGrid>
        </>
      )
    }
    if (view.kind === "shelf") {
      const scenes = (shelves.find((s) => s.id === view.id)?.scenes ?? []).filter((s) => matchesQuery(shelfQuery, s))
      return (
        <>
          <div className="sb-tools sb-tools--shelf">
            <SceneSearch value={shelfQuery} onChange={setShelfQuery} placeholder={`Search ${pageTitle.toLowerCase()}`} />
            {view.id === "others" && getAll}
          </div>
          <SceneGrid empty={shelfQuery ? "No scenes match." : "None here right now."} onClear={shelfQuery ? () => setShelfQuery("") : undefined}>
            {scenes.map(tile)}
          </SceneGrid>
        </>
      )
    }
    return (
      <>
        {load.state === "failed" && (
          <div className="sb-note" role="alert">
            <LobbyIcon name="warning" size={20} />
            <span>Public scenes couldn&apos;t load.</span>
            <Button
              variant="ghost"
              size="sm"
              icon="return"
              onClick={() => {
                setLoad({ state: "loading" })
                setAttempt(attempt + 1)
              }}
            >
              Try again
            </Button>
          </div>
        )}
        <Shelves
          shelves={shelves}
          tile={tile}
          upload={upload}
          othersActions={getAll}
          loading={loadingPublic}
          total={all.length}
          onSeeAll={(id) => go(id === "yours" ? { kind: "yours" } : { kind: "shelf", id })}
          onBrowseAll={() => go({ kind: "all" })}
        />
      </>
    )
  }

  // Everyone in a room sees what's in the game, once something is; only the host can take a scene out.
  const footer = (
    <>
      <AnimatePresence initial={false}>
        {inRoom && order.length > 0 && (
          <motion.div
            key="tray"
            className="sb-tray-wrap"
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
          >
            <GameTray chosen={order} sceneOf={(hash) => byHash.get(hash)} nudges={nudges} onRemove={isHost ? (hash) => game.onRemove(hash) : undefined} />
          </motion.div>
        )}
      </AnimatePresence>
      {!isHost && votes?.mine && <VoteBar left={votes.mine.left} nudge={voteNudge} />}
    </>
  )

  return createPortal(
    <div className="sb-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onDone()}>
      <div className={`sb${dropping ? " is-drop" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialog} tabIndex={-1} {...dropProps}>
        <header className="sb-head">
          {detail ? (
            <button type="button" className="sb-back" onClick={closeDetail}>
              <LobbyIcon name="back" size={18} /> <span className="sb-back-text">Back</span>
            </button>
          ) : view.kind !== "shelves" ? (
            <button type="button" className="sb-back" onClick={() => go(SHELVES)}>
              <LobbyIcon name="back" size={18} /> <span className="sb-back-text">Scene library</span>
            </button>
          ) : null}
          <h2 className={`sb-title${detail ? " is-hidden" : ""}`} id={titleId}>
            {view.kind === "shelves" && <LobbyIcon name="library" size={24} />}
            {(view.kind === "yours" || (view.kind === "shelf" && view.id === "others")) && <Icon name="custom" size={24} />} {pageTitle}
          </h2>
          {!isHost && coming > 0 && (
            <span className="sb-count" role="status">
              Getting {coming}...
            </span>
          )}
          {view.kind === "shelves" && !detail && (
            <button type="button" className="sb-head-btn" onClick={() => go({ kind: "all" })}>
              <LobbyIcon name="search" size={16} /> <span className="sb-head-btn-text">All scenes</span>
            </button>
          )}
          <Button variant="mint" size="sm" icon="check" className="sb-done" onClick={onDone}>
            Done
          </Button>
        </header>

        <div className="sb-scroll" ref={scroller}>
          {page()}
        </div>
        {footer}

        {refreshing && !detail && (
          <div className="sb-refresh" role="status">
            <span className="sb-refresh-spin" aria-hidden="true">
              <LobbyIcon name="retry" size={26} />
            </span>
            <strong>{refreshing}</strong>
            <span>Finding scenes for {plural(players.length)}</span>
          </div>
        )}
        {dropping && (
          <div className="sb-drop" aria-hidden="true">
            <LobbyIcon name="upload" size={34} /> Drop to add to your scenes
          </div>
        )}
        {toast && (
          <p className="sb-toast" role="alert">
            {toast}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}

const plural = (players: number) => (players === 1 ? "1 player" : `${players} players`)

/**
 * While the shelves show, someone joining or leaving changes what fits, so
 * the shelves fade under a short "Kenji joined" before they re-sort,
 * rather than jumping under the host's finger. Says who, or null.
 */
function useRefreshing(players: readonly { id: string; name: string }[], watching: boolean): string | null {
  const [shown, setShown] = useState<{ text: string; at: number } | null>(null)
  const last = useRef(players)
  // Who joined or left. The player list changes again right after a join (their details arrive),
  // so this only ever starts the overlay; hiding it is the effect below, which those changes don't touch.
  useEffect(() => {
    const before = last.current
    last.current = players
    if (!watching || before === players) return
    const was = new Set(before.map((p) => p.id))
    const now = new Set(players.map((p) => p.id))
    const joined = players.filter((p) => !was.has(p.id))
    const left = before.filter((p) => !now.has(p.id))
    if (joined.length === 0 && left.length === 0) return
    const text = joined.length === 1 && left.length === 0 ? `${joined[0].name} joined` : left.length === 1 && joined.length === 0 ? `${left[0].name} left` : "Players changed"
    setShown({ text, at: Date.now() })
  }, [players, watching])
  useEffect(() => {
    if (!shown) return
    const timer = window.setTimeout(() => setShown(null), REFRESH_MS)
    return () => window.clearTimeout(timer)
  }, [shown])
  return shown?.text ?? null
}

