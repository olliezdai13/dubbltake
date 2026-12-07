import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { JOIN_TIMEOUT_MS, JoinWatch } from "./join-watch"

describe("JoinWatch", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("gives up on a broker that never answers", () => {
    const onFail = vi.fn()
    new JoinWatch(onFail)
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS - 1)
    expect(onFail).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onFail).toHaveBeenCalledWith("no-broker")
  })

  it("gives up on a host that never answers the offer", () => {
    const onFail = vi.fn()
    new JoinWatch(onFail).brokerOpened()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).toHaveBeenCalledWith("no-answer")
  })

  it("blames the route when the host answered but the connection never opened", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.hostAnswered()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).toHaveBeenCalledWith("no-route")
  })

  it("gives up on a host that opens the channel but never accepts the join", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.hostAnswered()
    watch.channelOpened()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).toHaveBeenCalledWith("no-answer")
  })

  it("reports an unknown room code at once", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.peerError("peer-unavailable")
    expect(onFail).toHaveBeenCalledWith("no-room")
  })

  it("reports losing the broker before it opened", () => {
    const onFail = vi.fn()
    new JoinWatch(onFail).peerError("network")
    expect(onFail).toHaveBeenCalledWith("no-broker")
  })

  it("ignores losing the broker once the host has answered, as the connection is direct", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.hostAnswered()
    watch.peerError("network")
    expect(onFail).not.toHaveBeenCalled()
    watch.stop()
  })

  it("blames the route when ICE fails after the host answered", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.hostAnswered()
    watch.connectionLost()
    expect(onFail).toHaveBeenCalledWith("no-route")
  })

  it("treats a connection closed before the host answered as no answer", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.connectionLost()
    expect(onFail).toHaveBeenCalledWith("no-answer")
  })

  it("reports only the first failure", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.peerError("peer-unavailable")
    watch.peerError("peer-unavailable")
    watch.connectionLost()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).toHaveBeenCalledTimes(1)
  })

  it("does nothing once the join has succeeded", () => {
    const onFail = vi.fn()
    const watch = new JoinWatch(onFail)
    watch.brokerOpened()
    watch.channelOpened()
    watch.succeeded()
    watch.connectionLost()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).not.toHaveBeenCalled()
  })

  it("does nothing once stopped", () => {
    const onFail = vi.fn()
    new JoinWatch(onFail).stop()
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS)
    expect(onFail).not.toHaveBeenCalled()
  })
})
