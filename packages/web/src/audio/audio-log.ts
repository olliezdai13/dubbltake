/**
 * A console trail for the audio path (mic, takes, encoding, decoding,
 * playback), so a test on a phone, read through the browser's remote
 * console, shows where things went wrong. Everything is prefixed, so it can
 * be filtered on.
 */

const PREFIX = "[dubbltake audio]"

/** A step that happened. */
export function audioLog(message: string, ...details: unknown[]): void {
  console.warn(PREFIX, message, ...details)
}

/** A step that failed. */
export function audioError(message: string, ...details: unknown[]): void {
  console.error(PREFIX, message, ...details)
}

/** An AudioContext's state and rate, for the trail. */
export function describeContext(ctx: BaseAudioContext): string {
  return `ctx ${ctx.state} @ ${ctx.sampleRate} Hz, t=${ctx.currentTime.toFixed(2)}`
}
