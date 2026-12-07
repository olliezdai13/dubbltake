/** Runs `fn` after `ms`. Returns a function that cancels it. Tests replace it to control time. */
export type Scheduler = (fn: () => void, ms: number) => () => void

/** setTimeout without DOM or Node types: this package is built against plain ES2022. */
export const defaultScheduler: Scheduler = (fn, ms) => {
  const timers = globalThis as unknown as {
    setTimeout(fn: () => void, ms: number): unknown
    clearTimeout(id: unknown): void
  }
  const id = timers.setTimeout(fn, ms)
  return () => timers.clearTimeout(id)
}
