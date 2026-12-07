import { useEffect, useRef, useState } from "react"
import { currentReactions, type GameClient, type GameState, type Intent, type PeerId, type ScenePackage } from "@dubbltake/shared"
import { playSfx, useSfxQuiet } from "../sfx"
import {
  AppFrame,
  ChatPanel,
  CURTAIN_TIMING,
  FilmLeader,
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
    <RoundProvider client={client} scene={scene}>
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
              {splash && (
                <Splash
                  key={`${splash.title}:${splash.at}`}
                  enteredAt={splash.at}
                  durationMs={splash.durationMs}
                  hostNow={hostNow}
                  variant={splash.variant}
                  title={splash.title}
                  subtitle={splash.subtitle}
                  icon={splash.emoji ? <span className="dt-splash-emoji">{splash.emoji}</span> : undefined}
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
      {micSetup && <MicWizard kicker="Settings" leaveLabel="Cancel" onClose={() => setMicSetup(false)} />}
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
