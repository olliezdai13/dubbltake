/**
 * The PostHog tracker. Loaded only once an event is actually going to be
 * sent, so players who turn usage stats off never download it.
 *
 * Set up to send our events and nothing else: no autocapture, pageviews,
 * session replay, surveys, heatmaps, feature flags or remote scripts, and no
 * cookies (the browser id comes from analytics.ts). No person profiles, so
 * every event is anonymous. Each event carries `env`, the build's mode, so
 * events from `npm run dev` can be filtered out.
 */

import type { AnalyticsTracker } from "./tracker"

/** Set once PostHog has been set up on this page: it can only be set up once. */
let initialized = false

export async function loadPostHogTracker(key: string, host: string, distinctId: string, env: string): Promise<AnalyticsTracker> {
  const { default: posthog } = await import("posthog-js/dist/module.slim.no-external")
  if (initialized) {
    // Turned off and back on without a reload. reset() gave PostHog a new
    // random id for the rest of this page; ours takes over from the next load.
    posthog.opt_in_capturing()
  } else {
    init(posthog, key, host, distinctId)
    initialized = true
  }
  posthog.register({ env })
  return {
    track(event, props, leaving) {
      posthog.capture(event, props, leaving ? { transport: "sendBeacon", send_instantly: true } : undefined)
    },
    reset() {
      posthog.opt_out_capturing()
      posthog.reset()
    },
  }
}

type PostHog = (typeof import("posthog-js/dist/module.slim.no-external"))["default"]

function init(posthog: PostHog, key: string, host: string, distinctId: string): void {
  posthog.init(key, {
    api_host: host,
    persistence: "memory",
    bootstrap: { distinctID: distinctId },
    person_profiles: "identified_only",
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    disable_capture_url_hashes: true,
    save_campaign_params: false,
    mask_personal_data_properties: true,
  })
}
