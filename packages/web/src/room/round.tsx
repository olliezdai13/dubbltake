/**
 * What a round's screens share: the scene decoded once for playback and
 * recording, the one <video> it plays in, and the reveal. The phases of a round
 * each have their own screen, and the stage swaps them, but these outlive the
 * swaps: the audio decodes while everyone watches the original, and the reveal
 * plays on the same player.
 *
 * Mounted for the whole time in a room. Everything resets by itself when the
 * round's scene changes, and there's nothing to decode in the lobby.
 */

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { GameClient, ScenePackage } from "@dubbltake/shared"
import { unlockVideoOnGesture } from "../audio/unlock-on-gesture"
import type { LocalScene } from "../scene-editor/load-scene"
import { useReveal, type RevealView } from "../screens/use-reveal"
import { useStudio, type StudioTools } from "../screens/use-studio"

export interface RevealHandle {
  view: RevealView
  /** Lines whose takes this player gave up fetching, by clip id: they play silent here. */
  lostLines: string[]
  /** The browser wants a click before it plays audio. */
  blocked: boolean
  resume: () => void
}

export interface Round {
  /** The round's scene, decoded for playback, or null while decoding (and in the lobby). */
  media: LocalScene | null
  /** Why the scene couldn't be opened, if it couldn't. */
  error: string | null
  /** Player and recorder on the scene's audio, driving `video`. Works once `media` is set. */
  tools: () => StudioTools
  /**
   * The round's one video element. Show it on a screen with <SceneVideo />.
   * It's never re-created, so playback carries across screens.
   */
  video: HTMLVideoElement
  reveal: RevealHandle
}

interface RoundContextValue {
  round: Round
  /** Where the video waits, in the document, while no screen shows it. */
  park: (video: HTMLVideoElement) => void
}

const RoundContext = createContext<RoundContextValue | null>(null)

interface RoundProviderProps {
  client: GameClient
  /** The round's scene, once this browser has it. Null in the lobby. */
  scene: ScenePackage | null
  children: ReactNode
}

export function RoundProvider({ client, scene, children }: RoundProviderProps) {
  // One element for the whole room. Screens borrow it with <SceneVideo />.
  const [video] = useState(createSceneVideo)
  const studio = useStudio(scene, video)
  const reveal = useReveal(client, scene?.manifest.clips ?? null, studio.media, studio.tools)
  const parking = useRef<HTMLDivElement>(null)

  const url = studio.media?.videoUrl ?? null
  useEffect(() => setVideoSource(video, url), [video, url])
  // Safari on iPhone plays it with sound from timers (the watch-along, "Original") only once a tap has played it.
  useEffect(() => unlockVideoOnGesture(video), [video])

  // Taking the video out of the document would pause it, so it waits here when no screen shows it.
  const park = useCallback((el: HTMLVideoElement) => void parking.current?.appendChild(el), [])
  useLayoutEffect(() => {
    if (!video.isConnected) parking.current?.appendChild(video)
  }, [video])

  const round: Round = { media: studio.media, error: studio.error, tools: studio.tools, video, reveal }
  return (
    <RoundContext.Provider value={{ round, park }}>
      {children}
      <div ref={parking} hidden />
    </RoundContext.Provider>
  )
}

/** The round's shared resources. Only inside a RoundProvider. */
export function useRound(): Round {
  const value = useContext(RoundContext)
  if (!value) throw new Error("useRound needs a RoundProvider")
  return value.round
}

/**
 * Where the round's video shows on a screen. Moves the one element in
 * while mounted, and parks it again after. Only one screen should show it
 * at a time.
 */
export function SceneVideo({ hidden = false, className = "scene-video-slot" }: { hidden?: boolean; className?: string }) {
  const value = useContext(RoundContext)
  if (!value) throw new Error("SceneVideo needs a RoundProvider")
  const { round, park } = value
  const { video } = round
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const here = box.current
    if (!here) return
    here.appendChild(video)
    return () => {
      if (video.parentNode === here) park(video)
    }
  }, [video, park])

  return <div ref={box} className={className} hidden={hidden} />
}

function createSceneVideo(): HTMLVideoElement {
  const video = document.createElement("video")
  video.className = "scene-video"
  video.playsInline = true
  video.preload = "auto"
  return video
}

function setVideoSource(video: HTMLVideoElement, url: string | null): void {
  if (url) video.src = url
  else video.removeAttribute("src")
}
