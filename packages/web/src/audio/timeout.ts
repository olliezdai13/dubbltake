/**
 * Bounds on browser promises that can stay pending for good, which on
 * Safari for iPhone several do (resume() on an interrupted AudioContext, a
 * seek or play() on a video that isn't loading, a worker that never
 * answers). Nothing in a take or the reveal should wait on one forever.
 */

export class TimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`${what} took longer than ${(ms / 1000).toFixed(1)} s`)
    this.name = "TimeoutError"
  }
}

/** Rejects with a TimeoutError if `promise` hasn't settled within `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(what, ms)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** Resolves when `promise` does, or with `fallback` after `ms`, whichever is first. Never rejects for time. */
export function settleWithin<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<{ value: T; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ value: fallback(), timedOut: true }), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve({ value, timedOut: false })
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * Waits for `promise` unless `signal` aborts first, in which case it
 * rejects with an AbortError, and whatever `promise` resolves to later is
 * handed to `discard` (to close a mic that opened too late, say).
 */
export function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal, discard: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false
    const onAbort = () => {
      if (done) return
      done = true
      reject(new DOMException("Aborted", "AbortError"))
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener("abort", onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort)
        if (done) return discard(value)
        done = true
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort)
        if (done) return
        done = true
        reject(error)
      },
    )
  })
}
