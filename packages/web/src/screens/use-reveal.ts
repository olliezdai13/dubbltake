import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { RevealCoordinator, type GameClient, type RevealView, type SceneClip } from "@dubbltake/shared"
import { audioLog } from "../audio/audio-log"
import { RevealPlayer } from "../audio/reveal-player"
import { onNextGesture } from "../audio/unlock-on-gesture"
import type { AudioLayer } from "../audio/scene-player"
import type { LocalScene } from "../scene-editor/load-scene"
import type { StudioTools } from "./use-studio"

export type { RevealView } from "@dubbltake/shared"

/**
 * Wires the reveal to the screen: a RevealCoordinator (shared package)
 * gets the takes ready, tells the host and plays along, through a
 * RevealPlayer on the studio's audio. This only starts and stops it, and
 * re-renders a few times a second for the countdown.
 */
export function useReveal(
  client: GameClient,
  clips: readonly SceneClip[] | null,
  media: LocalScene | null,
  tools: () => StudioTools,
): { view: RevealView; lostLines: string[]; blocked: boolean; resume: () => void } {
  // The player is only made once the reveal needs it, as the video is rendered by then.
  const coordinator = useMemo(
    () =>
      media && clips
        ? new RevealCoordinator<AudioLayer[]>(client, clips, media.media.original.durationMs, () => {
            const { ctx, player } = tools()
            return new RevealPlayer(ctx, player, {
              voice: media.voice,
              noVoice: media.noVoice,
              durationSec: media.media.original.durationMs / 1000,
            })
          })
        : null,
    [client, clips, media, tools],
  )
  useEffect(() => coordinator?.start(), [coordinator])
  useSyncExternalStore(
    (listener) => coordinator?.subscribe(listener) ?? (() => {}),
    () => coordinator?.getVersion() ?? 0,
  )
  const view: RevealView = coordinator?.view() ?? { stage: "idle" }
  useTicker(view.stage === "drumroll" || view.stage === "playing")
  const blocked = coordinator?.isBlocked() ?? false
  // Any tap anywhere starts a blocked reveal, not just its own button, which a small screen may not show.
  useEffect(() => {
    if (!blocked || !coordinator) return
    return onNextGesture(() => {
      audioLog("reveal: a tap, so trying again")
      coordinator.resume()
    })
  }, [blocked, coordinator])
  return {
    view,
    lostLines: coordinator?.lostLines() ?? [],
    blocked,
    resume: () => coordinator?.resume(),
  }
}

/** Re-renders a few times a second while `active`, for the countdown and the stage. */
function useTicker(active: boolean) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setTick((n) => n + 1), 250)
    return () => window.clearInterval(timer)
  }, [active])
}
