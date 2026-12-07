/**
 * The page's audio session, on browsers that have the Audio Session API
 * (Safari 16.4 on; others ignore all of this).
 *
 * On an iPhone, changing the session's type reconfigures the device's
 * audio, and an AudioContext that's running gets "interrupted" by it: it
 * stops, and may only start again from a tap. Left on "auto", Safari
 * changes the type itself every time a mic opens and closes, which would
 * interrupt the scene's audio at the start of every take. So the session is
 * set to "play-and-record" once, as early as it can be (the tap that first
 * starts a round's audio, or the mic calibration), and stays there for the rest of
 * the visit. "play-and-record" also isn't muted by the silent switch.
 */

import { audioLog } from "./audio-log"

type SessionType = "auto" | "playback" | "transient" | "transient-solo" | "ambient" | "play-and-record"

function session(): { type: SessionType } | undefined {
  return (navigator as Navigator & { audioSession?: { type: SessionType } }).audioSession
}

/**
 * Call before opening a mic, ideally straight from the tap, before any
 * AudioContext for it is made. Returns whether the type changed just now
 * (so a running AudioContext may have been interrupted).
 */
export function prepareMicSession(): boolean {
  const s = session()
  if (!s || s.type === "play-and-record") return false
  const before = s.type
  try {
    s.type = "play-and-record"
  } catch (e) {
    // An older or stricter implementation: Safari's own switching still works.
    audioLog("audio session: couldn't set play-and-record", e)
    return false
  }
  audioLog(`audio session: ${before} -> ${s.type}`)
  return true
}
