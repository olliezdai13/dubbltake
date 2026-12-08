/**
 * A working mock of the in-room frame, for the styleguide: the shared
 * layout, every transition between a few sketch screens, reactions and the
 * cog. The screens here are sketches to show the kit in context, not the
 * real game screens.
 */

import { LayoutGroup, motion } from "motion/react"
import { useEffect, useRef, useState } from "react"
import { playSfx, useSfxQuiet } from "../sfx"
import {
  AppFrame,
  Avatar,
  Button,
  Card,
  ChatPanel,
  CURTAIN_TIMING,
  CHIP_SPRING,
  countdownLeadInMs,
  FilmLeader,
  FloatingReactions,
  IconButton,
  Panel,
  PlayerList,
  RecordingLight,
  SettingsCog,
  Splash,
  Stage,
  TicketStub,
  TimerBar,
  TimerRing,
  type ChatPanelMessage,
  type PlayerRowProps,
  type StageTransition,
  type Theme,
} from "../ui"
import { SAMPLE_AVATARS } from "./sample-avatars"

const clock = () => Date.now()

type DemoScreen = "lobby" | "watch" | "roles" | "dubbing" | "results"
const THEMES: Record<DemoScreen, Theme> = { lobby: "bright", watch: "dark", roles: "bright", dubbing: "dark", results: "bright" }

const PLAYERS = [
  { id: "you", name: "Ollie", avatar: SAMPLE_AVATARS[0], isHost: true },
  { id: "p2", name: "Sam", avatar: SAMPLE_AVATARS[1] },
  { id: "p3", name: "Priya", avatar: SAMPLE_AVATARS[2] },
  { id: "p4", name: "Jordan", avatar: SAMPLE_AVATARS[3] },
  { id: "p5", name: "Kit", avatar: SAMPLE_AVATARS[4] },
]
const REACTIONS = ["😂", "🤣", "😮", "😍", "👏", "🔥", "💀", "😬"]
const CHATTER = ["wait which one is mine", "lol", "ok I'm ready", "that take was SO good", "brb", "again again again"]

interface DemoReaction {
  id: number
  emoji: string
  playerId: string
}

export function DemoFrame() {
  const [screen, setScreen] = useState<DemoScreen>("lobby")
  const [transition, setTransition] = useState<StageTransition>("none")
  const [enteredAt, setEnteredAt] = useState(() => Date.now())
  const [leaderAt, setLeaderAt] = useState<number | null>(null)
  const [splash, setSplash] = useState<{ at: number; variant: "wrap" | "spectate" } | null>(null)
  const [reactions, setReactions] = useState<DemoReaction[]>([])
  const [latest, setLatest] = useState<Record<string, DemoReaction>>({})
  const [chat, setChat] = useState<ChatPanelMessage[]>([
    { id: 1, senderId: "p2", senderName: "Sam", senderAvatar: SAMPLE_AVATARS[1], text: "I call the villain" },
    { id: 2, senderId: "p3", senderName: "Priya", senderAvatar: SAMPLE_AVATARS[2], text: "nooo I wanted the villain 😭" },
    { id: 3, senderId: "you", senderName: "Ollie", senderAvatar: SAMPLE_AVATARS[0], text: "vote for it then!" },
  ])
  const nextId = useRef(100)
  const theme = THEMES[screen]
  // As in the game room, the frame takes the theme the stage is showing.
  const [frameTheme, setFrameTheme] = useState(theme)
  useSfxQuiet(screen === "dubbing")

  const go = (to: DemoScreen, how: StageTransition) => {
    const now = Date.now()
    setScreen(to)
    setTransition(how)
    setEnteredAt(now)
    setSplash(null)
    // Watch original fronts its scene with curtains and the countdown; the screen stays hidden until it ends.
    setLeaderAt(how === "curtains" && to === "watch" ? now + countdownLeadInMs(CURTAIN_TIMING, 3) : null)
  }

  const react = (emoji: string, playerId = "you") => {
    const r = { id: nextId.current++, emoji, playerId }
    setReactions((all) => [...all, r].slice(-30))
    setLatest((all) => ({ ...all, [playerId]: r }))
    window.setTimeout(() => setLatest((all) => (all[playerId]?.id === r.id ? omit(all, playerId) : all)), 3500)
  }

  const crowd = () => {
    for (let i = 0; i < 10; i++) {
      window.setTimeout(() => {
        const p = PLAYERS[1 + Math.floor(Math.random() * (PLAYERS.length - 1))]
        react(REACTIONS[Math.floor(Math.random() * REACTIONS.length)], p.id)
      }, i * 160)
    }
  }

  // Someone else says something. Narrow the window to collapse chat and watch the unread count pop.
  const incoming = () => {
    const p = PLAYERS[1 + Math.floor(Math.random() * (PLAYERS.length - 1))]
    const text = CHATTER[Math.floor(Math.random() * CHATTER.length)]
    setChat((c) => [...c, { id: nextId.current++, senderId: p.id, senderName: p.name, senderAvatar: p.avatar, text }])
  }

  const players: PlayerRowProps[] = PLAYERS.map((p, i) => ({
    ...p,
    isYou: p.id === "you",
    connected: p.id !== "p5",
    reaction: latest[p.id]?.emoji ?? null,
    reactionKey: latest[p.id]?.id,
    badge: screen === "lobby" && i === 3 ? "62%" : screen !== "lobby" && i < 3 ? "✓" : undefined,
    status: screen === "dubbing" ? (i < 2 ? "Done" : `${i + 2}/7`) : undefined,
  }))

  return (
    <div className="dt-sg-frame">
      <div className="dt-sg-controls">
        <span className="dt-sg-controls-label">Go to</span>
        <Button size="sm" variant="ghost" onClick={() => go("lobby", "swap")}>
          Lobby (shrink/grow)
        </Button>
        <Button size="sm" variant="red" onClick={() => go("watch", "curtains")}>
          Watch original (curtains + 3, 2, 1)
        </Button>
        <Button size="sm" variant="ghost" onClick={() => go("roles", "swap")}>
          Role assignment (shrink/grow)
        </Button>
        <Button size="sm" variant="mint" onClick={() => go("dubbing", "wipe")}>
          Dubbing (wipe)
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSplash({ at: Date.now(), variant: "wrap" })}>
          Splash: wrap
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSplash({ at: Date.now(), variant: "spectate" })}>
          Splash: spectating
        </Button>
        <Button size="sm" variant="butter" onClick={() => go("results", "curtains")}>
          Results (curtains)
        </Button>
        <span className="dt-sg-controls-label">React</span>
        {REACTIONS.map((e) => (
          <button key={e} type="button" className="dt-sg-emoji" onClick={() => react(e)} aria-label={`React ${e}`}>
            {e}
          </button>
        ))}
        <Button size="sm" variant="ghost" onClick={crowd}>
          Crowd goes wild
        </Button>
        <Button size="sm" variant="ghost" onClick={incoming}>
          Incoming chat
        </Button>
      </div>

      <AppFrame
        theme={frameTheme}
        leftBadge={players.length}
        rightActivity={chat.filter((m) => m.senderId !== "you").map((m) => m.id)}
        left={
          <>
            <TicketStub code="K7QF2" />
            <Panel title="Players" actions={<span className="dt-sg-count">5</span>}>
              <PlayerList players={players} />
            </Panel>
          </>
        }
        cog={<SettingsCog onReturnToLobby={() => go("lobby", "curtains")} onLeave={() => {}} leaveLabel="Close room" />}
        right={
          <ChatPanel
            messages={chat}
            ownId="you"
            onSend={(text) => setChat((c) => [...c, { id: nextId.current++, senderId: "you", senderName: "Ollie", senderAvatar: SAMPLE_AVATARS[0], text }])}
          />
        }
      >
        <Stage
          screenKey={screen}
          transition={transition}
          enteredAt={enteredAt}
          hostNow={clock}
          theme={theme}
          tone={screen === "lobby" ? "calm" : "red"}
          onShownThemeChange={setFrameTheme}
          startsAt={leaderAt ?? undefined}
          overlay={
            <>
              {leaderAt !== null && <FilmLeader startsAt={leaderAt} showFrom={enteredAt + CURTAIN_TIMING.closeMs}hostNow={clock} title="Round 1" />}
              {splash && (
                <Splash
                  enteredAt={splash.at}
                  hostNow={clock}
                  variant={splash.variant}
                  title={splash.variant === "wrap" ? "That's a wrap!" : "You're spectating this one!"}
                  subtitle={splash.variant === "wrap" ? "Every line recorded" : "Grab some popcorn"}
                />
              )}
              <FloatingReactions reactions={reactions} />
            </>
          }
        >
          <DemoScreenView screen={screen} />
        </Stage>
      </AppFrame>
    </div>
  )
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...record }
  delete rest[key]
  return rest
}

function DemoScreenView({ screen }: { screen: DemoScreen }) {
  switch (screen) {
    case "lobby":
      return <LobbySketch />
    case "watch":
      return <WatchSketch />
    case "roles":
      return <RolesSketch />
    case "dubbing":
      return <DubbingSketch />
    case "results":
      return <ResultsSketch />
  }
}

function LobbySketch() {
  return (
    <div className="dt-sk">
      <h2 className="dt-sk-title">Set up the show</h2>
      <div className="dt-sk-grid">
        <Card>
          <h3 className="dt-sk-h">Mode</h3>
          <div className="dt-sk-chips">
            <span className="dt-sk-chip is-on">Collaborate</span>
            <span className="dt-sk-chip is-off">Versus</span>
            <span className="dt-sk-chip is-off">Team Versus</span>
          </div>
        </Card>
        <Card>
          <h3 className="dt-sk-h">Scenes</h3>
          <div className="dt-sk-scene">
            <span className="dt-sk-scene-num">1</span> The Haunted Lighthouse <span className="dt-sk-muted">0:48 · 3 roles</span>
          </div>
          <div className="dt-sk-scene">
            <span className="dt-sk-scene-num">2</span> Detective Noir <span className="dt-sk-muted">1:12 · 4 roles</span>
          </div>
        </Card>
      </div>
      <div className="dt-sk-cta">
        <Button size="lg" variant="mint" icon="play">
          Start game
        </Button>
      </div>
    </div>
  )
}

function WatchSketch() {
  return (
    <div className="dt-sk dt-sk--center">
      <div className="dt-sk-video">
        <span>🎬 The original scene plays here</span>
      </div>
      <div className="dt-sk-row">
        <Button variant="ghost" icon="skip" size="sm">
          Vote to skip
        </Button>
        <span className="dt-sk-muted">2 of 5 want to skip</span>
      </div>
    </div>
  )
}

const ROLES = [
  { id: "r1", name: "The Captain", lines: 6 },
  { id: "r2", name: "The Ghost", lines: 4 },
  { id: "r3", name: "Narrator", lines: 3 },
]

function RolesSketch() {
  const [votes, setVotes] = useState<Record<string, string[]>>({ r1: ["p2", "p3"], r2: ["p4"], r3: [] })
  const [endsAt] = useState(() => Date.now() + 30_000)
  const toggle = (roleId: string) => {
    const has = votes[roleId].includes("you")
    if (!has) playSfx("vote-land")
    setVotes({ ...votes, [roleId]: has ? votes[roleId].filter((id) => id !== "you") : [...votes[roleId], "you"] })
  }
  return (
    <div className="dt-sk">
      <div className="dt-sk-row dt-sk-row--between">
        <h2 className="dt-sk-title">Who plays who?</h2>
        <TimerRing endsAt={endsAt} durationMs={30_000} hostNow={clock} />
      </div>
      <LayoutGroup>
        <div className="dt-sk-roles">
          {ROLES.map((role) => (
            <Card key={role.id} interactive selected={votes[role.id].includes("you")} onClick={() => toggle(role.id)} className="dt-sk-role">
              <span className="dt-sk-role-tag">{role.lines} lines</span>
              <h3 className="dt-sk-role-name">{role.name}</h3>
              <div className="dt-sk-role-votes">
                {votes[role.id].map((id) => {
                  const p = PLAYERS.find((x) => x.id === id)!
                  return (
                    <motion.span
                      key={id}
                      layoutId={`vote-${id}-${role.id}`}
                      initial={{ y: -40, scale: 0.4, opacity: 0 }}
                      animate={{ y: 0, scale: 1, opacity: 1 }}
                      transition={CHIP_SPRING}
                    >
                      <Avatar avatar={p.avatar} seed={p.id} size="md" />
                    </motion.span>
                  )
                })}
              </div>
            </Card>
          ))}
        </div>
      </LayoutGroup>
      <div className="dt-sk-cta">
        <Button variant="mint" icon="check">
          Lock in
        </Button>
      </div>
    </div>
  )
}

function DubbingSketch() {
  const [recording, setRecording] = useState(false)
  const [endsAt] = useState(() => Date.now() + 95_000)
  useEffect(() => {
    if (!recording) return
    const t = window.setTimeout(() => setRecording(false), 2500)
    return () => window.clearTimeout(t)
  }, [recording])
  return (
    <div className="dt-sk dt-sk--studio">
      <div className="dt-sk-row dt-sk-row--between">
        <span className="dt-sk-progress">Line 3 of 7</span>
        <RecordingLight on={recording} />
      </div>
      <div className="dt-sk-video dt-sk-video--small">
        <span>🎞️ The line's clip</span>
      </div>
      <div className="dt-sk-script">
        <span className="dt-sk-role-tag">The Captain</span>
        <p>Nobody leaves this lighthouse until the fog lifts. Nobody!</p>
      </div>
      <div className="dt-sk-controls">
        <IconButton icon="previous" label="Previous" caption />
        <IconButton icon="original" label="Original" caption />
        <IconButton icon={recording ? "stop" : "record"} label={recording ? "Stop" : "Record"} variant="red" size="lg" caption onClick={() => setRecording(!recording)} />
        <IconButton icon="play" label="Listen" caption />
        <IconButton icon="next" label="Next" caption variant="mint" />
      </div>
      <TimerBar endsAt={endsAt} durationMs={120_000} hostNow={clock} label="Time left" />
    </div>
  )
}

function ResultsSketch() {
  const [rows, setRows] = useState([
    { id: "p3", score: 875 },
    { id: "you", score: 750 },
    { id: "p2", score: 500 },
    { id: "p4", score: 375 },
    { id: "p5", score: 125 },
  ])
  const shuffle = () => {
    playSfx("score-tick")
    setRows((r) => r.map((x) => ({ ...x, score: x.score + [0, 125, 250, 375, 500][Math.floor(Math.random() * 5)] })).sort((a, b) => b.score - a.score))
  }
  return (
    <div className="dt-sk">
      <div className="dt-sk-row dt-sk-row--between">
        <h2 className="dt-sk-title">Round 1 results</h2>
        <Button size="sm" variant="butter" onClick={shuffle}>
          Next round's votes
        </Button>
      </div>
      <ol className="dt-sk-board">
        {rows.map((row, i) => {
          const p = PLAYERS.find((x) => x.id === row.id)!
          return (
            <motion.li key={row.id} layout transition={{ type: "spring", stiffness: 420, damping: 30 }} className={`dt-sk-board-row${i === 0 ? " is-top" : ""}`}>
              <span className="dt-sk-board-rank">{i + 1}</span>
              <Avatar avatar={p.avatar} seed={p.id} size="lg" />
              <span className="dt-sk-board-name">{p.name}</span>
              {i === 0 && <span className="dt-sk-trophy">🏆 Most lines</span>}
              <motion.span key={row.score} className="dt-sk-board-score" initial={{ scale: 1.4 }} animate={{ scale: 1 }}>
                {row.score}
              </motion.span>
            </motion.li>
          )
        })}
      </ol>
    </div>
  )
}
