import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { currentScene, sceneSourceTitle, skipVoteCount, type DubbableRole, type Player, type SceneClip, type SharedPlayback } from "@dubbltake/shared"
import { WatchSync } from "../audio/watch-sync"
import { SceneVideo, useRound } from "../room/round"
import { Avatar, Button, CHIP_SPRING, Icon, useHostTime, type HostClock } from "../ui"
import { formatClock } from "./format"
import { speakingRoles } from "./reveal-model"
import { sceneSource } from "./scene-source"
import type { ScreenProps } from "./screen-props"
import "./watch-roles.css"

/**
 * Watch original: everyone watches the round's scene with its original voices
 * at the same moment, before dubbing. Each player's video follows the host's
 * clock (WatchSync), so a player who re-joins picks it up at the current point.
 * Anyone can vote to skip the rest, the host included; once every connected
 * player has, the game moves on. The curtains and film leader in front of it
 * are the frame's (room/GameRoom.tsx).
 */
export function WatchOriginal({ state, ownId, hostNow, submit, scene: pkg }: ScreenProps) {
  const { media, video } = useRound()
  const watch = state.watch!
  const scene = currentScene(state)
  const source = scene ? sceneSource(scene.title, pkg && sceneSourceTitle(pkg.manifest)) : null
  const ready = media !== null
  // Only the timing, so a skip vote changing the state doesn't restart the sync.
  const { startsAt, endsAt } = watch
  const timing = useMemo(() => ({ startsAt, endsAt }), [startsAt, endsAt])
  const { blocked, resume } = useWatchSync(video, ready, timing, hostNow)
  const count = skipVoteCount(state)
  const ownSkip = ownId !== null && watch.skipVotes.includes(ownId)
  const connected = state.players.filter((p) => p.connected)

  return (
    <div className="wo">
      <header className="wo-head">
        <span className="wo-eyebrow">
          Scene {state.roundIndex + 1}
          {source && <span className="wo-source"> · {source}</span>}
        </span>
        <h2 className="wo-title">{scene?.title ?? "The scene"}</h2>
      </header>

      <div className="wo-screen">
        <SceneVideo hidden={!ready} className="wo-video" />
        {!ready && <p className="wo-loading">Opening the scene...</p>}
        {blocked && (
          <div className="wo-blocked">
            <p>Your browser didn't start the video by itself.</p>
            <Button variant="mint" icon="play" onClick={resume}>
              Watch
            </Button>
          </div>
        )}
      </div>
      <SceneProgress playback={timing} hostNow={hostNow} />

      <footer className="wo-foot">
        <div className="wo-roles">
          <span className="wo-roles-label">Listen out for</span>
          <RoleTags roles={scene?.roles ?? []} clips={pkg?.manifest.clips ?? []} playback={timing} hostNow={hostNow} />
        </div>

        <div className="wo-skip">
          <SkipPips players={connected} votes={watch.skipVotes} />
          <Button
            variant={ownSkip ? "mint" : "ghost"}
            icon={ownSkip ? "check" : "skip"}
            aria-pressed={ownSkip}
            onClick={() => submit({ type: "VOTE_SKIP_WATCH", skip: !ownSkip })}
          >
            {ownSkip ? "Skip voted" : "Skip"}
          </Button>
          <span className="wo-skip-count" role="status">
            {count.votes}/{count.of}
          </span>
        </div>
      </footer>
    </div>
  )
}

/** A thin film-strip progress line under the video, with the time left. Its own component, so only it redraws each frame. */
function SceneProgress({ playback, hostNow }: { playback: SharedPlayback; hostNow: HostClock }) {
  const now = useHostTime(hostNow, playback.endsAt + 100)
  const length = playback.endsAt - playback.startsAt
  const fraction = length > 0 ? Math.min(1, Math.max(0, (now - playback.startsAt) / length)) : 0
  return (
    <div className="wo-progress">
      <div className="wo-progress-track">
        <div className="wo-progress-fill" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <span className="wo-progress-time">{formatClock((playback.endsAt - now) / 1000)}</span>
    </div>
  )
}

/**
 * The scene's characters, each lit while one of its lines is playing, the
 * way the Reveal lights its cast chips. Off the host clock, so every screen
 * lights the same tag at the same moment. Its own component, so only it
 * redraws each frame.
 */
function RoleTags({
  roles,
  clips,
  playback,
  hostNow,
}: {
  roles: readonly DubbableRole[]
  clips: readonly SceneClip[]
  playback: SharedPlayback
  hostNow: HostClock
}) {
  const now = useHostTime(hostNow, playback.endsAt + 100)
  const sceneSec = now >= playback.startsAt && now < playback.endsAt ? (now - playback.startsAt) / 1000 : -1
  const speaking = speakingRoles(clips, sceneSec)
  return (
    <span className="wo-roles-list">
      {roles.map((role) => {
        const lit = speaking.has(role.id)
        return (
          <motion.span
            key={role.id}
            className={["wo-role-tag", lit && "is-speaking"].filter(Boolean).join(" ")}
            animate={{ y: lit ? -3 : 0, scale: lit ? 1.06 : 1 }}
            transition={CHIP_SPRING}
          >
            {role.name}
          </motion.span>
        )
      })}
    </span>
  )
}

/** One avatar per connected player: lit with a check once they've voted to skip. */
function SkipPips({ players, votes }: { players: readonly Player[]; votes: readonly string[] }) {
  return (
    <span className="wo-pips" aria-hidden="true">
      {players.map((p) => {
        const voted = votes.includes(p.id)
        return (
          <span key={p.id} className={`wo-pip${voted ? " is-voted" : ""}`} title={p.name}>
            <Avatar avatar={p.avatar} seed={p.id} size="sm" dimmed={!voted} />
            <AnimatePresence>
              {voted && (
                <motion.span
                  className="wo-pip-check"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  exit={{ scale: 0 }}
                  transition={CHIP_SPRING}
                >
                  <Icon name="check" size={12} />
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        )
      })}
    </span>
  )
}

/** Runs a WatchSync on the video while it's ready, and shows when it's blocked. */
function useWatchSync(video: HTMLVideoElement, ready: boolean, timing: SharedPlayback, hostNow: () => number) {
  const [blocked, setBlocked] = useState(false)
  const syncRef = useRef<WatchSync | null>(null)

  useEffect(() => {
    if (!ready) return
    const sync = new WatchSync(video, timing, hostNow, setBlocked)
    syncRef.current = sync
    return () => {
      sync.stop()
      if (syncRef.current === sync) syncRef.current = null
    }
  }, [video, ready, timing, hostNow])

  return { blocked, resume: () => syncRef.current?.resume() }
}
