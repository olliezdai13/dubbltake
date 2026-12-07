/**
 * The host's link to the signaling server (the "broker") can drop while
 * the room is open: a network blip, the laptop sleeping, or the browser
 * throttling a background tab. Players already in the room are connected
 * directly and don't notice, but the broker forgets the room code, so
 * anyone new trying to join is told there's no such room. The host keeps
 * re-registering its code until the broker has it again.
 */

/** Waits between attempts to get the room code back, in ms. The last one repeats. */
export const BROKER_RETRY_MS = [1000, 2000, 5000, 10_000, 30_000] as const

/** How long to wait before attempt `attempt` (0 is the first). */
export function brokerRetryDelay(attempt: number): number {
  return BROKER_RETRY_MS[Math.min(Math.max(0, attempt), BROKER_RETRY_MS.length - 1)]
}

/** Errors that mean the broker link dropped, rather than something about the room itself. */
export const BROKER_LINK_ERRORS: ReadonlySet<string> = new Set(["network", "server-error", "socket-error", "socket-closed", "disconnected"])
