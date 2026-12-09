/**
 * The app's analytics (analytics.ts has the rules, events.ts the full list of
 * what's sent). Call `analytics.track(...)`; never import a provider directly.
 *
 * Sends only when the build has a PostHog key (VITE_POSTHOG_KEY, with
 * VITE_POSTHOG_HOST): set for the official site's build, and in a
 * git-ignored .env file for anyone who wants to see their own events in dev
 * (README, Getting started).
 */

import { useSyncExternalStore } from "react"
import { Analytics, type AnalyticsSetting } from "./analytics"
import type { Place } from "./events"
import { loadPostHogTracker } from "./posthog-tracker"

export type { AnalyticsEvent, AnalyticsEvents, Place } from "./events"
export type { AnalyticsSetting } from "./analytics"

const KEY = (import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim()
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined)?.trim() || "https://eu.i.posthog.com"

/** The dev tool pages (README, Development tools): nothing is sent from them. */
const DEV_PAGES = /^#(mocks|styleguide|autodebug)\b/

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

function globalPrivacyControl(): boolean {
  if (typeof navigator === "undefined") return false
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
}

export const analytics = new Analytics({
  storage: browserStorage(),
  globalPrivacyControl: globalPrivacyControl(),
  loadTracker: KEY ? (id) => loadPostHogTracker(KEY, HOST, id, import.meta.env.MODE) : null,
  newId: () => crypto.randomUUID(),
  paused: () => typeof location !== "undefined" && DEV_PAGES.test(location.hash),
})

/** The usage stats setting, re-rendering on change. */
export function useAnalyticsSetting(): AnalyticsSetting {
  return useSyncExternalStore(analytics.subscribe, analytics.getSetting)
}

let place: Place = "landing"
let round = 0

/** Where the player is now, sent as `session_ended` if the page closes there. */
export function setPlace(next: Place, nextRound = 0): void {
  place = next
  round = nextRound
}

let started = false

/** Sends `app_opened`, and `session_ended` when the page closes. Once per page. */
export function startAnalyticsSession(): void {
  if (started || typeof window === "undefined") return
  started = true
  analytics.track("app_opened", { returning: analytics.returning })
  // Once per stay: a page kept in the back/forward cache can come back and end again.
  let ended = false
  window.addEventListener("pagehide", () => {
    if (ended) return
    ended = true
    analytics.trackLeaving("session_ended", { last_place: place, round })
  })
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) ended = false
  })
}
