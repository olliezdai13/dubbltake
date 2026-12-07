/**
 * One AudioContext for the mic outside a round: the mic setup wizard and
 * the mic test (room/MicTest.tsx). Made in the first tap and kept for the
 * rest of the visit, the way the dubbing desk keeps one context across
 * takes, rather than a new one each time the mic is used. That keeps every
 * mic path on the same, proven pattern, and on Safari spares each run a new
 * context that may need a fresh tap to start. It's suspended while nothing
 * uses it, so it doesn't hold the audio hardware.
 */

import { audioLog, describeContext } from "./audio-log"
import { prepareMicSession } from "./audio-session"

let shared: AudioContext | null = null
let users = 0

/**
 * The shared context, resumed. Call from a tap or click (Safari only lets
 * audio start from one), and hand it back with releaseMicContext when done.
 */
export function acquireMicContext(): AudioContext {
  // On an iPhone, switching the audio session to recording stops a running AudioContext,
  // so it's switched first, before the context is made or resumed.
  prepareMicSession()
  if (!shared || shared.state === "closed") {
    shared = new AudioContext({ latencyHint: "interactive" })
    audioLog("mic context: made", describeContext(shared))
  }
  users++
  void shared.resume().catch(() => {})
  return shared
}

/** Hands the context back. Once nothing uses it, it's suspended (not closed: it's used again next time). */
export function releaseMicContext(ctx: AudioContext): void {
  if (ctx !== shared) return
  users = Math.max(0, users - 1)
  if (users === 0 && ctx.state === "running") void ctx.suspend().catch(() => {})
}
