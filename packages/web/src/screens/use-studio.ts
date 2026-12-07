import { useCallback, useEffect, useRef, useState } from "react"
import type { ScenePackage } from "@dubbltake/shared"
import { audioError, audioLog, describeContext } from "../audio/audio-log"
import { prepareMicSession } from "../audio/audio-session"
import { ScenePlayer } from "../audio/scene-player"
import { TakeRecorder } from "../audio/take-recorder"
import { resumeOnGesture } from "../audio/unlock-on-gesture"
import { loadScenePackage, type LocalScene } from "../scene-editor/load-scene"

export interface StudioTools {
  ctx: AudioContext
  player: ScenePlayer
  recorder: TakeRecorder
}

export interface Studio {
  /** The scene decoded for playback, or null while decoding. */
  media: LocalScene | null
  error: string | null
  /** Player and recorder on the scene's AudioContext. Only call once `media` is set. */
  tools: () => StudioTools
}

/**
 * Everything a round plays and records with, for one scene: an
 * AudioContext, the decoded stems and video, a ScenePlayer and a
 * TakeRecorder, all on `video`, the element the scene plays in. All closed
 * when the scene changes or the round goes away, which also stops any take
 * in progress and releases the mic.
 */
export function useStudio(pkg: ScenePackage | null, video: HTMLVideoElement): Studio {
  const ctxRef = useRef<AudioContext | null>(null)
  const toolsRef = useRef<StudioTools | null>(null)
  const [media, setMedia] = useState<LocalScene | null>(null)
  /** Kept with the scene it's about, so a new scene starts without it. */
  const [failure, setFailure] = useState<{ sceneHash: string; message: string } | null>(null)

  useEffect(() => {
    if (!pkg) return
    const ctx = new AudioContext({ latencyHint: "interactive" })
    ctxRef.current = ctx
    // Made outside a tap, so Safari on iPhone keeps it suspended until the next one. That tap
    // also sets the audio session up for recording before the context starts, as changing it
    // later (when the first take opens the mic) would stop the context mid-take.
    const stopUnlock = resumeOnGesture(ctx, prepareMicSession)
    audioLog("studio: audio made", describeContext(ctx))
    ctx.addEventListener("statechange", () => audioLog(`studio: audio is now ${ctx.state}`, describeContext(ctx)))
    let live = true
    let loaded: LocalScene | null = null
    loadScenePackage(pkg, ctx).then(
      (scene) => {
        audioLog(`studio: scene decoded, ${scene.noVoice.duration.toFixed(2)} s`)
        if (!live) return URL.revokeObjectURL(scene.videoUrl)
        loaded = scene
        setMedia(scene)
      },
      (e: unknown) => {
        audioError("studio: the scene didn't load", e)
        if (live) setFailure({ sceneHash: pkg.sceneHash, message: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      live = false
      stopUnlock()
      toolsRef.current?.recorder.close()
      toolsRef.current?.player.stop()
      toolsRef.current = null
      ctxRef.current = null
      void ctx.close()
      if (loaded) URL.revokeObjectURL(loaded.videoUrl)
      setMedia(null)
    }
  }, [pkg])

  const tools = useCallback((): StudioTools => {
    if (!toolsRef.current) {
      const ctx = ctxRef.current
      if (!ctx) throw new Error("The scene isn't ready yet.")
      const player = new ScenePlayer(ctx, video, { followMix: true })
      toolsRef.current = { ctx, player, recorder: new TakeRecorder(ctx, player) }
    }
    return toolsRef.current
  }, [video])

  const error = failure && failure.sceneHash === pkg?.sceneHash ? failure.message : null
  return { media, error, tools }
}
