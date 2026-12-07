import { currentScene, REACTION_EMOJIS, type ReactionEmoji } from "@dubbltake/shared"
import { motion } from "motion/react"
import { useState } from "react"
import { SceneVideo, useRound } from "../room/round"
import { Avatar, Button, CHIP_SPRING, useHostTime } from "../ui"
import { playerLook } from "./results-data"
import { castChips, speakingPlayers } from "./reveal-model"
import "./results.css"
import "./reveal.css"
import type { ScreenProps } from "./screen-props"

/**
 * The reveal: everyone's dubs played together over the scene, once, big. Nobody
 * controls it: it starts when the lead-in is over and moves on by itself when
 * it's done. Players send reactions from the bar under the video; the frame
 * floats them up the stage and shows them in the player list
 * (room/GameRoom.tsx).
 */
export function Reveal({ state, ownId, submit, scene: pkg, hostNow }: ScreenProps) {
  const { media, reveal } = useRound()
  const { view, lostLines, blocked, resume } = reveal
  const scene = currentScene(state)
  const roles = scene?.roles ?? []
  const lost = new Set(lostLines)
  const chips = castChips(state.cast, roles.map((r) => r.id))
  const holder = new Map(state.cast.map((c) => [c.roleId, c.playerId]))
  const audible = (clipId: string) => {
    const role = roles.find((r) => r.clipIds.includes(clipId))
    return role !== undefined && state.dubs[clipId]?.playerId === holder.get(role.id) && !lost.has(clipId)
  }
  // Whose line it is, from the host clock, so every screen lights the same chip at the same moment.
  // A line with no take still lights its player.
  const playback = state.reveal?.playback ?? null
  const now = useHostTime(hostNow, playback ? playback.endsAt + 100 : 0)
  const sceneSec = playback && view.stage === "playing" ? (now - playback.startsAt) / 1000 : -1
  const speaking = speakingPlayers(pkg?.manifest.clips ?? [], state.cast, sceneSec)

  return (
    <div className="rv">
      <div className="rv-screen">
        <SceneVideo hidden={!media} className="scene-video-slot rv-video" />
        {blocked && (
          <div className="rv-blocked">
            <Button variant="butter" size="lg" icon="play" onClick={resume}>
              Play the sound
            </Button>
          </div>
        )}
      </div>

      <div className="rvp-under">
        <ul className="rvp-cast" aria-label="Who's in the dub">
          {chips.map((chip) => {
            const look = playerLook(state, chip.playerId)
            const lit = speaking.has(chip.playerId)
            const clipIds = chip.roleIds.flatMap((id) => roles.find((r) => r.id === id)?.clipIds ?? [])
            const silent = clipIds.filter((id) => !audible(id)).length
            return (
              <motion.li
                key={chip.playerId}
                className={["rvp-chip", lit && "is-speaking"].filter(Boolean).join(" ")}
                animate={{ y: lit ? -4 : 0, scale: lit ? 1.04 : 1 }}
                transition={CHIP_SPRING}
                title={silent > 0 ? `${silent} of ${clipIds.length} lines silent` : undefined}
              >
                <Avatar avatar={look.avatar} seed={chip.playerId} size="sm" dimmed={!look.connected} />
                <span className="rvp-chip-text">
                  <span className="rvp-chip-name">
                    {look.name}
                    {chip.playerId === ownId && " (you)"}
                  </span>
                  <span className="rvp-chip-roles">{chip.roleIds.map((id) => roles.find((r) => r.id === id)?.name ?? "").join(", ")}</span>
                </span>
              </motion.li>
            )
          })}
        </ul>
        <ReactionBar onReact={(emoji) => submit({ type: "SEND_REACTION", emoji })} />
      </div>

      {view.stage === "drumroll" && view.have + view.lost < view.total && (
        <p className="rs-note" role="status">
          Getting everyone's takes ({view.have} of {view.total})...
        </p>
      )}
      {lost.size > 0 && (
        <p className="rs-note">
          {lost.size === 1 ? "1 take" : `${lost.size} takes`} didn't reach you, so {lost.size === 1 ? "that line plays" : "those lines play"} silent here.
        </p>
      )}
    </div>
  )
}

/** Big emoji buttons. Each press gives a little bounce, so a quick burst feels good. */
function ReactionBar({ onReact }: { onReact: (emoji: ReactionEmoji) => void }) {
  const [pressed, setPressed] = useState<{ emoji: ReactionEmoji; n: number } | null>(null)
  return (
    <div className="rv-reactions" role="group" aria-label="React">
      {REACTION_EMOJIS.map((emoji) => (
        <button
          key={pressed?.emoji === emoji ? `${emoji}-${pressed.n}` : emoji}
          type="button"
          className={["rv-react", pressed?.emoji === emoji && "is-pressed"].filter(Boolean).join(" ")}
          aria-label={`React ${emoji}`}
          onClick={() => {
            setPressed((p) => ({ emoji, n: (p?.n ?? 0) + 1 }))
            onReact(emoji)
          }}
        >
          {emoji}
        </button>
      ))}
    </div>
  )
}
