import { useEffect, useRef, useState } from "react"
import { LEAD_IN_MS, type GameState, type PeerId } from "@dubbltake/shared"
import { phaseSplash, WRAP_SPLASH, type RoomSplash } from "./room-splash"

/**
 * The splash over the stage, if any: the one that closes a phase (see
 * phaseSplash: the cast, "Voting time!" or Solo's "Round N complete!"), or "That's a wrap!" the moment a
 * dubber finishes, in front of the waiting room. A player who re-joins already
 * finished doesn't get the wrap again.
 */
export function useRoomSplash(state: GameState, ownId: PeerId | null, hostNow: () => number): RoomSplash | null {
  const done = state.phase === "dubbing" && ownId !== null && (state.dubbing?.done.includes(ownId) ?? false)
  const [wrapAt, setWrapAt] = useState<number | null>(null)
  const wasDone = useRef(done)

  useEffect(() => {
    if (done && !wasDone.current) setWrapAt(hostNow())
    wasDone.current = done
  }, [done, hostNow])

  const closing = phaseSplash(state, ownId)
  if (done && wrapAt !== null) {
    const wrap: RoomSplash = { at: wrapAt, durationMs: LEAD_IN_MS.splash, ...WRAP_SPLASH }
    // Solo: the host's wrap ends the phase. It's the same splash, already up, so it keeps going until then.
    if (closing?.title === wrap.title) return { ...wrap, durationMs: closing.at + closing.durationMs - wrapAt, closesPhase: true }
    return wrap
  }
  return closing
}
