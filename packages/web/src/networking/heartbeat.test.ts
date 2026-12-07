import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS, Heartbeat, isHeartbeat } from "./heartbeat"

describe("Heartbeat", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("sends a heartbeat every interval", () => {
    const send = vi.fn()
    const beat = new Heartbeat(send, () => {})
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3)
    expect(send).toHaveBeenCalledTimes(3)
    expect(isHeartbeat(send.mock.calls[0][0])).toBe(true)
    beat.stop()
  })

  it("stays alive while the other side keeps talking", () => {
    const onSilent = vi.fn()
    const beat = new Heartbeat(() => {}, onSilent)
    for (let t = 0; t < HEARTBEAT_TIMEOUT_MS * 3; t += HEARTBEAT_INTERVAL_MS) {
      vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS)
      beat.heard()
    }
    expect(onSilent).not.toHaveBeenCalled()
    beat.stop()
  })

  it("reports silence once, then stops", () => {
    const send = vi.fn()
    const onSilent = vi.fn()
    new Heartbeat(send, onSilent)
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS + HEARTBEAT_INTERVAL_MS)
    expect(onSilent).toHaveBeenCalledTimes(1)
    const sent = send.mock.calls.length
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS * 2)
    expect(onSilent).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(sent)
  })

  it("tells heartbeats apart from game messages", () => {
    expect(isHeartbeat({ type: "HEARTBEAT" })).toBe(true)
    expect(isHeartbeat({ type: "INTENT" })).toBe(false)
    expect(isHeartbeat(null)).toBe(false)
  })
})
