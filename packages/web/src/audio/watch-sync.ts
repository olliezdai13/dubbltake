/**
 * Keeps a <video> on the host's timeline for the watch-along, with its own
 * sound. What to do is decided by followWatchAlong in the shared package; this
 * applies it a few times a second. If the browser blocks playback without a
 * click, it stops trying and says so until resume() is called from one. No UI
 * here.
 */

import { followWatchAlong, watchAlongTime, type SharedPlayback } from "@dubbltake/shared"
import { audioError } from "./audio-log"
import { followSceneVolume } from "./volume-mix"

const SYNC_INTERVAL_MS = 250

export class WatchSync {
  private readonly video: HTMLVideoElement
  private readonly watch: SharedPlayback
  private readonly hostNow: () => number
  private readonly onBlocked: (blocked: boolean) => void
  private readonly timer: number
  private readonly unfollowVolume: () => void
  private blocked = false
  private live = true

  constructor(video: HTMLVideoElement, watch: SharedPlayback, hostNow: () => number, onBlocked: (blocked: boolean) => void) {
    this.video = video
    this.watch = watch
    this.hostNow = hostNow
    this.onBlocked = onBlocked
    this.unfollowVolume = followSceneVolume(video)
    this.tick()
    this.timer = window.setInterval(() => this.tick(), SYNC_INTERVAL_MS)
  }

  /** From a click, so the browser lets the video start. */
  resume(): void {
    this.setBlocked(false)
    this.video.currentTime = watchAlongTime(this.watch, this.hostNow())
    this.video.muted = false
    void this.video.play()
  }

  stop(): void {
    this.live = false
    window.clearInterval(this.timer)
    this.unfollowVolume()
    this.video.pause()
  }

  private tick(): void {
    if (this.blocked) return
    const video = this.video
    const { pause, seekTo, play } = followWatchAlong(this.watch, this.hostNow(), video)
    if (pause) video.pause()
    if (seekTo !== null) video.currentTime = seekTo
    if (!play) return
    video.muted = false
    video.play().catch((e: unknown) => {
      if (this.live && !(e instanceof DOMException && e.name === "AbortError")) audioError("watch-along: the video didn't play", e)
      if (this.live && e instanceof DOMException && e.name === "NotAllowedError") this.setBlocked(true)
    })
  }

  private setBlocked(blocked: boolean): void {
    this.blocked = blocked
    this.onBlocked(blocked)
  }
}
