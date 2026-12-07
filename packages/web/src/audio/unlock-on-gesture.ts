/**
 * Lets audio start on browsers that only allow it from a tap or click.
 *
 * Safari on iPhone is the strict one. An AudioContext stays suspended until
 * resume() is called during a tap, and comes back "interrupted" after a
 * phone call or a trip to the home screen. A <video> won't play with sound
 * until play() has been called on it during a tap. The game starts audio
 * from timers and network messages (the countdown, the reveal), so instead
 * every tap anywhere is used to unlock whatever is still locked.
 *
 * The events are the ones Safari counts as a user gesture for media:
 * touchend and click, not touchstart or pointerdown, plus keydown for
 * desktop browsers.
 */

import { audioError, audioLog } from "./audio-log"

export const GESTURE_EVENTS =["touchend", "click", "keydown"] as const

function onEveryGesture(handler: () => void): () => void {
  for (const type of GESTURE_EVENTS) window.addEventListener(type, handler, { capture: true, passive: true })
  return () => {
    for (const type of GESTURE_EVENTS) window.removeEventListener(type, handler, { capture: true })
  }
}

/** Calls `handler` on the next tap, click or key press, once. Returns a function that cancels it. */
export function onNextGesture(handler: () => void): () => void {
  const stop = onEveryGesture(() => {
    stop()
    handler()
  })
  return stop
}

/**
 * Resumes `ctx` on each tap while it isn't running, for as long as it's
 * open. `beforeResume` runs first, in the tap (to set the audio session up
 * before the context starts, say). Returns a function that stops listening.
 */
export function resumeOnGesture(ctx: BaseAudioContext & { resume(): Promise<void> }, beforeResume?: () => void): () => void {
  const stop = onEveryGesture(() => {
    // Safari's "interrupted" state isn't in the standard type.
    const state = ctx.state as string
    if (state === "closed") return stop()
    if (state === "running") return
    beforeResume?.()
    audioLog(`tap: resuming the audio (was ${state})`)
    ctx.resume().then(
      () => audioLog(`tap: audio now ${ctx.state}`),
      (e: unknown) => audioError("tap: couldn't resume the audio", e),
    )
  })
  return stop
}

/**
 * Unlocks `video` for playback with sound on the first tap: a play() during
 * the tap is what Safari wants, and pausing straight away (muted, so nothing
 * is heard) leaves the element as it was. Skipped if it's already playing.
 * Returns a function that stops listening.
 */
export function unlockVideoOnGesture(video: HTMLVideoElement): () => void {
  const stop = onEveryGesture(() => {
    stop()
    if (!video.paused) return
    const muted = video.muted
    video.muted = true
    video.play().catch(() => {})
    video.pause()
    video.muted = muted
    audioLog("tap: video unlocked")
  })
  return stop
}
