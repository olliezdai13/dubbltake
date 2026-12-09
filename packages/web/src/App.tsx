import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react"
import { useClientView, useGameController } from "./networking/use-game"
import { analytics } from "./analytics"
import { useRoomAnalytics } from "./analytics/hooks"
import { askForMicEarly } from "./audio/mic-recorder"
import { DubDownloadsProvider } from "./download/DubDownloadsProvider"
import { DubList } from "./download/DubList"
import { LibraryProvider, roomLibraryUi } from "./library/library-ui"
import { openLibrary } from "./library/open-library"
import { LibraryPromptDialog, LibraryRoomEffects } from "./screens/lobby/LibraryPrompt"
import { GameRoom } from "./room/GameRoom"
import { DesktopOnly } from "./screens/DesktopOnly"
import { GameEnded } from "./screens/GameEnded"
import { Landing } from "./screens/Landing"
import { fileUrl, SCENES_URL } from "./starter/scenes-host"
import { starterPack } from "./starter/starter-pack"

/** A starter scene's thumbnail on the scenes host, straight from there (cached by the browser like every file there). */
const starterThumbnailUrl = (sha256: string) => fileUrl(SCENES_URL, sha256)
import { Editor } from "./scene-editor/Editor"
import { isMocksHash } from "./mocks/route"
import { AppFrame, Button, Wordmark } from "./ui"

const EDITOR_HASH = "#editor"
const AUTO_DEBUG_HASH = "#autodebug"
const STYLEGUIDE_HASH = "#styleguide"

// The UI kit's showcase. Loaded on demand so it never weighs on the game.
const Styleguide = lazy(() => import("./styleguide/Styleguide").then((m) => ({ default: m.Styleguide })))
// Every game screen with made-up data (#mocks). Also loaded on demand.
const Mocks = lazy(() => import("./mocks/Mocks").then((m) => ({ default: m.Mocks })))
// The automatic scene maker's debug view (#autodebug), a developer tool. Loaded on demand.
const AutoDebug = lazy(() => import("./scene-editor/auto/debug/AutoDebug").then((m) => ({ default: m.AutoDebug })))

/** Tracks location.hash, which picks between the game and the scene editor. */
function useHash(): string {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return hash
}

function App() {
  const hash = useHash()
  const backToGame = () => (window.location.hash = "")
  if (hash === STYLEGUIDE_HASH) {
    return (
      <Suspense fallback={null}>
        <Styleguide onBack={backToGame} />
      </Suspense>
    )
  }
  if (isMocksHash(hash)) {
    return (
      <Suspense fallback={null}>
        <Mocks hash={hash} onBack={backToGame} />
      </Suspense>
    )
  }
  if (hash === AUTO_DEBUG_HASH) {
    return (
      <DesktopOnly what="The scene maker's debug view" onBack={backToGame}>
        <AppFrame theme="dark" mainOnly pageScroll pageSize={{ width: 1280, minWidth: 784 }}>
          <div className="dt-editor-page">
            <header className="dt-editor-header">
              <Wordmark size="sm" />
              <Button variant="ghost" size="sm" onClick={backToGame}>
                Back to the game
              </Button>
            </header>
            <Suspense fallback={null}>
              <AutoDebug />
            </Suspense>
          </div>
        </AppFrame>
      </DesktopOnly>
    )
  }
  if (hash === EDITOR_HASH) {
    return (
      <DesktopOnly what="The scene editor" onBack={backToGame}>
        <AppFrame theme="dark" mainOnly pageScroll pageSize={{ width: 1280, minWidth: 784 }}>
          <div className="dt-editor-page">
            <header className="dt-editor-header">
              <Wordmark size="sm" />
              <Button variant="ghost" size="sm" onClick={backToGame}>
                Back to the game
              </Button>
            </header>
            <Editor />
          </div>
        </AppFrame>
      </DesktopOnly>
    )
  }
  return <Game onOpenEditor={() => (window.location.hash = EDITOR_HASH)} />
}

/**
 * The game. Hosting or joining, this tab plays through one GameClient,
 * so every screen is built the same way for the host and everyone else;
 * the host's controls follow `isHost` in the state. The room object is
 * only there for what belongs to running the room.
 */
function Game({ onOpenEditor }: { onOpenEditor: () => void }) {
  const [controller, { client, room, roomCode, connection, error, libraryRoom }] = useGameController()
  const { state, ownId, scene, scenes, roomClosed, dubs } = useClientView(client)
  // The scene library, with everyone else's scenes in the room.
  const libraryUi = useMemo(() => roomLibraryUi(libraryRoom), [libraryRoom])
  const dropped = connection === "disconnected" || connection === "error"
  useRoomAnalytics({ client, state, isHost: room !== null, dropped, roomClosed })
  // Dub videos keep going across every screen of the room, Disconnected included.
  const withDownloads = (children: ReactNode) => (
    <DubDownloadsProvider session={client} dubs={dubs}>
      {children}
    </DubDownloadsProvider>
  )

  if (dropped && state) {
    return withDownloads(
      <GameEnded
        hostLeft={roomClosed}
        onRejoin={() => controller.rejoin()}
        onBack={() => controller.reset()}
        download={client && dubs.length > 0 ? <DubList dubs={dubs} getTake={client.getTake} /> : undefined}
      />,
    )
  }
  if (client && state) {
    return withDownloads(
      <LibraryProvider value={libraryUi}>
      <LibraryRoomEffects state={state} />
      <LibraryPromptDialog />
      <GameRoom
        client={client}
        state={state}
        ownId={ownId}
        scene={scene}
        scenes={scenes}
        roomCode={roomCode}
        onLeave={() => controller.leave()}
        leaveLabel={room ? "Close room" : "Leave room"}
        onAddScene={
          room
            ? (pkg) => {
                analytics.track("scene_added", { source: "file" })
                return room.addScene(pkg)
              }
            : undefined
        }
        sceneBrowser={{
          getCatalog: starterPack.getCatalog,
          thumbnailUrl: starterThumbnailUrl,
          getManifest: starterPack.getManifest,
          ...(room && {
            addPublic: (sceneHash: string) => {
              analytics.track("scene_added", { source: "starter" })
              return room.addStarterScene(sceneHash)
            },
            addOwn: async (sceneHash: string) => {
              analytics.track("scene_added", { source: "own" })
              return room.addScene(await (await openLibrary()).loadPackage(sceneHash))
            },
          }),
        }}
        onRetrySceneDownload={() => client.retrySceneDownload()}
      />
      </LibraryProvider>,
    )
  }
  return (
    <Landing
      onHost={(name, avatar) => {
        leaveLanding("host")
        controller.host(name, avatar)
      }}
      onJoin={(code, name, avatar) => {
        leaveLanding("join")
        controller.join(code, name, avatar)
      }}
      joining={connection === "connecting"}
      error={error ?? (dropped ? "Couldn't join that room." : null)}
      onOpenEditor={onOpenEditor}
    />
  )
}

/** Leaving the landing page to host or join, which is when the mic permission is first asked for. */
function leaveLanding(choice: "host" | "join"): void {
  analytics.track("landing_choice", { choice })
  void askForMicEarly().then((result) => analytics.track("mic_permission", { result }))
}

export default App
