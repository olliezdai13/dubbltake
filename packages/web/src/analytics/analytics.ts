/**
 * The analytics facade: the one place that decides whether an event is sent.
 * Nothing is sent unless all of these hold:
 *
 * - this build has a tracker (it was built with a provider key),
 * - the player hasn't turned usage stats off in the settings cog,
 * - the browser doesn't send Global Privacy Control,
 * - it isn't paused (the dev tool pages).
 *
 * The browser is known by a random id kept in localStorage, made on the first
 * event sent, so returning players can be counted. Turning usage stats off
 * deletes it. Pure apart from what's passed in, so it can be tested without a
 * browser; index.ts builds the app's instance.
 */

import type { AnalyticsEvent, AnalyticsEvents, TrackedEvent } from "./events"
import type { AnalyticsTracker } from "./tracker"

export const SETTING_KEY = "dubbltake.analytics"
export const ID_KEY = "dubbltake.analytics-id"

/** Events waiting for the tracker to load. More than this and the oldest go. */
const MAX_QUEUED = 50

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface AnalyticsDeps {
  /** Null when the browser won't give us storage (then usage stats are on, with no id kept). */
  storage: KeyValueStorage | null
  /** The browser's Global Privacy Control signal. When true, nothing is ever sent. */
  globalPrivacyControl: boolean
  /** Loads this build's tracker for a browser id. Null when the build sends nothing. */
  loadTracker: ((distinctId: string) => Promise<AnalyticsTracker>) | null
  newId: () => string
  /** True while nothing should be sent whatever the setting, such as on the dev tool pages. */
  paused?: () => boolean
}

export interface AnalyticsSetting {
  /** The player's own choice in the settings cog. On unless they turned it off. */
  enabled: boolean
  /** Off whatever the player chooses, because the browser sends Global Privacy Control. */
  blockedByBrowser: boolean
}

/** An event's properties, left out for events that have none. */
export type PropsArg<E extends AnalyticsEvent> = AnalyticsEvents[E] extends Record<string, never> ? [] : [props: AnalyticsEvents[E]]

export class Analytics {
  /** Whether this browser had an id before this page loaded. */
  readonly returning: boolean
  private setting: AnalyticsSetting
  private readonly listeners = new Set<() => void>()
  private tracker: AnalyticsTracker | null = null
  private loading = false
  /** Bumped on every opt-out, so a tracker that finishes loading afterwards is dropped. */
  private generation = 0
  private queue: [string, Record<string, unknown>][] = []
  private readonly sentOnce = new Set<string>()
  private readonly deps: AnalyticsDeps

  constructor(deps: AnalyticsDeps) {
    this.deps = deps
    this.returning = this.read(ID_KEY) !== null
    this.setting = { enabled: this.read(SETTING_KEY) !== "off", blockedByBrowser: deps.globalPrivacyControl }
  }

  track<E extends AnalyticsEvent>(event: E, ...[props]: PropsArg<E>): void {
    this.send(event, props ?? {})
  }

  /** Sends an event worked out elsewhere (game-events.ts). */
  trackEvent({ event, props }: TrackedEvent): void {
    this.send(event, props)
  }

  /** Sends an event only the first time `key` is used on this page. */
  trackOnce<E extends AnalyticsEvent>(key: string, event: E, ...props: PropsArg<E>): void {
    if (!this.active() || this.sentOnce.has(key)) return
    this.sentOnce.add(key)
    this.track(event, ...props)
  }

  /**
   * For the page closing: sent at once as a beacon if the tracker has
   * loaded, otherwise dropped, as there's no time left to load it.
   */
  trackLeaving<E extends AnalyticsEvent>(event: E, ...[props]: PropsArg<E>): void {
    if (!this.active() || !this.tracker) return
    this.tracker.track(event, { ...props }, true)
  }

  getSetting = (): AnalyticsSetting => this.setting

  setEnabled(enabled: boolean): void {
    if (enabled === this.setting.enabled) return
    if (enabled) {
      this.remove(SETTING_KEY)
    } else {
      this.write(SETTING_KEY, "off")
      this.remove(ID_KEY)
      this.tracker?.reset()
      this.tracker = null
      this.loading = false
      this.queue = []
      this.generation++
    }
    this.setting = { ...this.setting, enabled }
    for (const listener of this.listeners) listener()
  }

  /** Calls `listener` when the setting changes. Returns the unsubscribe. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private send(event: string, props: object): void {
    if (!this.active()) return
    const payload = { ...props }
    if (this.tracker) {
      this.tracker.track(event, payload)
      return
    }
    this.queue.push([event, payload])
    if (this.queue.length > MAX_QUEUED) this.queue.shift()
    this.load()
  }

  private active(): boolean {
    return this.deps.loadTracker !== null && this.setting.enabled && !this.setting.blockedByBrowser && !this.deps.paused?.()
  }

  private load(): void {
    const loadTracker = this.deps.loadTracker
    if (this.loading || !loadTracker) return
    this.loading = true
    const generation = this.generation
    loadTracker(this.distinctId()).then(
      (tracker) => {
        if (generation !== this.generation) return
        this.tracker = tracker
        this.loading = false
        for (const [event, props] of this.queue) tracker.track(event, props)
        this.queue = []
      },
      () => {
        // Blocked or offline: send nothing this page, and don't keep retrying.
        if (generation !== this.generation) return
        this.queue = []
      },
    )
  }

  private distinctId(): string {
    const stored = this.read(ID_KEY)
    if (stored) return stored
    const id = this.deps.newId()
    this.write(ID_KEY, id)
    return id
  }

  private read(key: string): string | null {
    try {
      return this.deps.storage?.getItem(key) ?? null
    } catch {
      return null
    }
  }

  private write(key: string, value: string): void {
    try {
      this.deps.storage?.setItem(key, value)
    } catch {
      // Still applies for this page.
    }
  }

  private remove(key: string): void {
    try {
      this.deps.storage?.removeItem(key)
    } catch {
      // Nothing more to do.
    }
  }
}
