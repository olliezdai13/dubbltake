import { describe, expect, it } from "vitest"
import { BROKER_LINK_ERRORS, BROKER_RETRY_MS, brokerRetryDelay } from "./broker-retry"

describe("brokerRetryDelay", () => {
  it("backs off, then keeps trying at the longest wait", () => {
    expect(brokerRetryDelay(0)).toBe(1000)
    expect(brokerRetryDelay(1)).toBe(2000)
    expect(brokerRetryDelay(BROKER_RETRY_MS.length - 1)).toBe(30_000)
    expect(brokerRetryDelay(100)).toBe(30_000)
  })

  it("treats a negative attempt as the first", () => {
    expect(brokerRetryDelay(-1)).toBe(1000)
  })
})

describe("BROKER_LINK_ERRORS", () => {
  it("covers a dropped link but not a taken room code", () => {
    expect(BROKER_LINK_ERRORS.has("network")).toBe(true)
    expect(BROKER_LINK_ERRORS.has("unavailable-id")).toBe(false)
  })
})
