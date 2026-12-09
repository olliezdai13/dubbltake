import type { AnalyticsTracker } from "./tracker"

/** Keeps every event in memory, for tests. */
export class MemoryTracker implements AnalyticsTracker {
  readonly events: { event: string; props: Record<string, unknown> }[] = []
  /** Whether each event was sent as the page closed. */
  readonly leaving: boolean[] = []
  resets = 0

  track(event: string, props: Record<string, unknown>, leaving = false): void {
    this.events.push({ event, props })
    this.leaving.push(leaving)
  }

  reset(): void {
    this.resets++
  }

  names(): string[] {
    return this.events.map((e) => e.event)
  }
}
