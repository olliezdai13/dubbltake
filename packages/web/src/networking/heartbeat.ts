/**
 * Liveness check on a game connection. WebRTC doesn't reliably tell the
 * other side when a tab closes, crashes or loses its network: PeerJS only
 * gives up once ICE reports "failed", which can take half a minute or
 * never happen. So each side sends a small heartbeat every couple of
 * seconds and treats a connection that has gone quiet for too long as
 * dropped.
 *
 * Heartbeats live inside the transports and never reach game logic.
 */

export const HEARTBEAT_INTERVAL_MS = 2_000
/** Generous, as browsers slow timers in background tabs to about once a second. */
export const HEARTBEAT_TIMEOUT_MS = 10_000

const HEARTBEAT_MESSAGE = { type: "HEARTBEAT" } as const

export function isHeartbeat(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { type?: unknown }).type === HEARTBEAT_MESSAGE.type
}

export class Heartbeat {
  private lastHeard = Date.now()
  private readonly timer: ReturnType<typeof setInterval>

  /**
   * @param send sends a heartbeat to the other side.
   * @param onSilent called once if nothing arrives for HEARTBEAT_TIMEOUT_MS.
   */
  constructor(send: (message: typeof HEARTBEAT_MESSAGE) => void, onSilent: () => void) {
    this.timer = setInterval(() => {
      if (Date.now() - this.lastHeard > HEARTBEAT_TIMEOUT_MS) {
        this.stop()
        onSilent()
        return
      }
      send(HEARTBEAT_MESSAGE)
    }, HEARTBEAT_INTERVAL_MS)
  }

  /** Call on anything arriving from the other side, heartbeat or not. */
  heard(): void {
    this.lastHeard = Date.now()
  }

  stop(): void {
    clearInterval(this.timer)
  }
}
