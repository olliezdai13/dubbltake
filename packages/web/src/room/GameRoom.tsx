import { useEffect, useRef, useState } from "react"
import { currentReactions, type GameClient, type GameState, type Intent, type PeerId, type ScenePackage } from "@dubbltake/shared"
import { playSfx, useSfxQuiet } from "../sfx"
import {
  AppFrame,
  type StageTransition,
  ChatPanel,
  CURTAIN_TIMING,
  FilmLeader,
  WIPE_TIMING,
  FloatingReactions,
  Panel,
  PlayerList,
  SettingsCog,
  Splash,
  Stage,
  RoomCodeChip,
  TicketStub,
  type PlayerRowProps,
} from "../ui"
import { MicWizard } from "../mic-setup/MicWizard"
import { MicSettings } from "./MicSettings"
import { useRecordPlayed } from "../library/recent-scenes"
import { PhaseScreen, type PhaseScreenProps } from "./PhaseScreen"
import { playerStatus } from "./player-status"
import { filmLeaderTitle, presentationOf, screenKeyOf } from "./presentation"
import { RoundProvider } from "./round"
import { splashToShow, type RoomSplash } from "./room-splash"
import { useRoomSplash } from "./use-room-splash"
import { useWakeLock } from "./use-wake-lock"
import "./room.css"

interface GameRoomProps extends Pick<PhaseScreenProps, "onAddScene" | "onRetrySceneDownload" | "sceneBrowser"> {
  client: GameClient
  state: GameState
  ownId: PeerId | null
  scene: ScenePackage | null
  scenes: ReadonlyMap<string, ScenePackage>
  /** Null while the host's room is still being created. */
  roomCode: string | null
  onLeave: () => void
  leaveLabel: string
  /** Starts with the settings cog open: for #mocks. */
  settingsOpen?: boolean
}

/**
 * Every in-room screen, in the shared frame: the ticket and player list on the
 * left, chat and the settings cog on the right, and the phase's screen on the
 * stage in the middle, arriving with its transition (room/presentation.ts) on
 * the host's clock.
 */
export function GameRoom({ client, state, ownId, scene, scenes, roomCode, onLeave, leaveLabel, onAddScene, onRetrySceneDownload, sceneBrowser, settingsOpen }: GameRoomProps) {
  const { hostNow } = client
  const look = presentationOf(state.phase)
  const timing = state.phaseTiming
  const own = state.players.find((p) => p.id === ownId)
  const submit = (intent: Intent) => client.submit(intent)
  const revealing = state.phase === "reveal" && state.reveal !== null
  const splash = useRoomSplash(state, ownId, hostNow)
  const roundScene = useSceneBehindCover(scene, look.transition, timing.enteredAt, hostNow)
  const shownSplash = useSplashUntilCovered(splash, look.transition, timing.enteredAt)
  // The frame follows the theme the stage is showing, not the phase's, so it
  // switches behind the curtains or the wipe along with the stage.
  const [frameTheme, setFrameTheme] = useState(look.theme)
  // The mic setup wizard, opened from the cog. It closes when dubbing starts, as the desk needs the mic.
  const dubbing = state.phase === "dubbing"
  const [micSetup, setMicSetup] = useState(false)
  if (dubbing && micSetup) setMicSetup(false)

  useSfxQuiet(look.quiet)
  // The Scene library recommends scenes this browser hasn't played lately.
  useRecordPlayed(state)
  useJoinSound(state.players.length)
  // A phone that locks itself mid-game drops out of the room.
  useWakeLock()
  // Reactions show on avatars for a moment, so the list re-renders while the reveal is on.
  useTicker(revealing)
  const latest = revealing ? currentReactions(state.reveal!.reactions, hostNow()) : null

  const players: PlayerRowProps[] = state.players.map((p) => {
    const status = playerStatus(state, p.id)
    const reaction = latest?.get(p.id)
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isHost: p.isHost,
      isYou: p.id === ownId,
      connected: p.connected,
      status: status.text,
      badge: status.done ? "✓" : undefined,
      reaction: reaction?.emoji ?? null,
      reactionKey: reaction?.id,
    }
  })
  const avatarOf = new Map(state.players.map((p) => [p.id, p.avatar]))

  return (
    <RoundProvider client={client} scene={roundScene}>
      <AppFrame
        theme={frameTheme}
        leftBadge={state.players.length}
        rightActivity={state.chat.filter((m) => m.senderId !== ownId).map((m) => m.id)}
        // Only in the lobby, where players join: on game screens it would cover the corner (e.g. the desk's REC light).
        mainCorner={state.phase === "lobby" ? <RoomCodeChip code={roomCode} /> : undefined}
        left={
          <>
            <TicketStub code={roomCode} />
            <Panel title="Players" actions={<span className="dt-room-count">{state.players.length}</span>}>
              <PlayerList players={players} />
            </Panel>
          </>
        }
        right={
          <ChatPanel
            messages={state.chat.map((m) => ({ ...m, senderAvatar: avatarOf.get(m.senderId) }))}
            ownId={ownId}
            onSend={(text) => submit({ type: "SEND_CHAT", text })}
          />
        }
        cog={
          <SettingsCog
            onReturnToLobby={own?.isHost && state.phase !== "lobby" ? () => submit({ type: "RETURN_TO_LOBBY" }) : undefined}
            micTest={<MicSettings dubbing={dubbing} onSetUp={() => setMicSetup(true)} />}
            onLeave={onLeave}
            leaveLabel={leaveLabel}
            defaultOpen={settingsOpen}
          />
        }
      >
        <Stage
          screenKey={screenKeyOf(state)}
          transition={look.transition}
          enteredAt={timing.enteredAt}
          hostNow={hostNow}
          theme={look.theme}
          tone={look.tone}
          onShownThemeChange={setFrameTheme}
          startsAt={look.filmLeader ? timing.startsAt : undefined}
          overlay={
            <>
              {look.filmLeader && (
                <FilmLeader
                  key={screenKeyOf(state)}
                  startsAt={timing.startsAt}
                  showFrom={timing.enteredAt + CURTAIN_TIMING.closeMs}
                  hostNow={hostNow}
                  title={filmLeaderTitle(state)}
                />
              )}
              {shownSplash && (
                <Splash
                  key={`${shownSplash.title}:${shownSplash.at}`}
                  enteredAt={shownSplash.at}
                  durationMs={shownSplash.durationMs}
                  hostNow={hostNow}
                  variant={shownSplash.variant}
                  title={shownSplash.title}
                  subtitle={shownSplash.subtitle}
                  icon={shownSplash.emoji ? <span className="dt-splash-emoji">{shownSplash.emoji}</span> : undefined}
                />
              )}
              {revealing && <FloatingReactions reactions={state.reveal!.reactions} />}
            </>
          }
        >
          <PhaseScreen
            client={client}
            state={state}
            ownId={ownId}
            scene={scene}
            scenes={scenes}
            hostNow={hostNow}
            submit={submit}
            onAddScene={onAddScene}
            onRetrySceneDownload={onRetrySceneDownload}
            sceneBrowser={sceneBrowser}
            onLeave={onLeave}
          />
        </Stage>
      </AppFrame>
      {micSetup && <MicWizard kicker="Settings" leaveLabel="Cancel" source="settings" onClose={() => setMicSetup(false)} />}
    </RoundProvider>
  )
}

/** A sound when someone joins the room. Not for the players already there when this mounts. */
function useJoinSound(playerCount: number) {
  const last = useRef(playerCount)
  useEffect(() => {
    if (playerCount > last.current) playSfx("join")
    last.current = playerCount
  }, [playerCount])
}

/** Re-renders a few times a second while `active`. */
function useTicker(active: boolean) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setTick((n) => n + 1), 250)
    return () => window.clearInterval(timer)
  }, [active])
}

/**
 * The scene the round's media (room/round.tsx) should hold. A phase that
 * arrives under curtains or a wipe keeps the old screen up until the cover
 * has closed (ui/transitions/Stage.tsx), and that screen still shows the
 * round's one video: so the old scene stays until then, and the next one
 * loads behind the cover. Otherwise the old screen would show the video
 * blank, then the next scene's first frame, as the cover closes over it.
 */
function useSceneBehindCover(scene: ScenePackage | null, transition: StageTransition, enteredAt: number, hostNow: () => number): ScenePackage | null {
  const cover = coverTimingOf(transition)
  const closedAt = enteredAt + (cover?.closeMs ?? 0)
  const [held, setHeld] = useState(scene)
  const covered = hostNow() >= closedAt
  if (held !== scene && covered) setHeld(scene)
  // One timer for the moment the cover closes, rather than re-rendering the room every frame.
  useEffect(() => {
    if (held === scene || covered) return
    const timer = window.setTimeout(() => setHeld(scene), closedAt - hostNow())
    return () => window.clearTimeout(timer)
  }, [held, scene, covered, closedAt, hostNow])
  return held === scene || covered ? scene : held
}

function coverTimingOf(transition: StageTransition) {
  return transition === "curtains" ? CURTAIN_TIMING : transition === "wipe" ? WIPE_TIMING : null
}

/** The splash to show: a phase's closing splash stays up until the next phase's cover has closed (splashToShow). */
function useSplashUntilCovered(splash: RoomSplash | null, transition: StageTransition, enteredAt: number): RoomSplash | null {
  const [last, setLast] = useState<RoomSplash | null>(null)
  const id = (s: RoomSplash | null) => (s ? `${s.title}:${s.at}:${s.durationMs}` : null)
  if (splash?.closesPhase && id(splash) !== id(last)) setLast(splash)
  return splashToShow(splash, last, coverTimingOf(transition)?.closeMs ?? null, enteredAt)
}
