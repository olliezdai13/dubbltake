/**
 * Where analytics events go: one implementation per provider
 * (posthog-tracker.ts, and memory-tracker.ts for tests). The app never talks
 * to a tracker directly, only to the facade in analytics.ts, which decides
 * whether anything is sent at all.
 */
export interface AnalyticsTracker {
  /**
   * Sends one event. Properties are already checked against events.ts.
   * `leaving` is set while the page is closing, so it must go out at once
   * (a beacon) or not at all.
   */
  track(event: string, props: Record<string, unknown>, leaving?: boolean): void
  /** Forgets this browser: called when the player turns usage stats off. */
  reset(): void
}
