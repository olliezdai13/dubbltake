/**
 * Cancelling a download, without depending on the DOM: AbortSignalLike is
 * the part of AbortSignal this package uses, so a browser's or Node's
 * AbortSignal fits it, and Canceller makes one where there's no
 * AbortController type to hand.
 */

export interface AbortSignalLike {
  readonly aborted: boolean
  addEventListener(type: "abort", listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: "abort", listener: () => void): void
}

export class Canceller {
  private readonly listeners = new Set<() => void>()
  private done = false

  readonly signal: AbortSignalLike = {
    get aborted() {
      return false
    },
    addEventListener: (_type, listener) => {
      if (!this.done) this.listeners.add(listener)
    },
    removeEventListener: (_type, listener) => {
      this.listeners.delete(listener)
    },
  }

  constructor() {
    Object.defineProperty(this.signal, "aborted", { get: () => this.done })
  }

  abort(): void {
    if (this.done) return
    this.done = true
    const listeners = [...this.listeners]
    this.listeners.clear()
    for (const listener of listeners) listener()
  }
}

/** What a cancelled download rejects with. */
export function abortError(): Error {
  const error = new Error("Download cancelled")
  error.name = "AbortError"
  return error
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError"
}

/**
 * Calls onAbort once if the signal aborts. Returns a function that stops
 * listening, for when the work finishes first.
 */
export function onAbort(signal: AbortSignalLike | undefined, onAbort: () => void): () => void {
  if (!signal) return () => {}
  signal.addEventListener("abort", onAbort, { once: true })
  return () => signal.removeEventListener("abort", onAbort)
}
