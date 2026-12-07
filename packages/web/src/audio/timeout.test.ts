import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { settleWithin, TimeoutError, unlessAborted, withTimeout } from "./timeout"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const never = () => new Promise<number>(() => {})

describe("withTimeout", () => {
  it("passes a result or error through when in time", async () => {
    await expect(withTimeout(Promise.resolve(1), 100, "x")).resolves.toBe(1)
    await expect(withTimeout(Promise.reject(new Error("boom")), 100, "x")).rejects.toThrow("boom")
  })

  it("rejects with a TimeoutError naming what hung", async () => {
    const result = withTimeout(never(), 1500, "Encoding the take")
    vi.advanceTimersByTime(1500)
    await expect(result).rejects.toThrow(TimeoutError)
    await expect(result).rejects.toThrow("Encoding the take took longer than 1.5 s")
  })
})

describe("settleWithin", () => {
  it("gives the value when in time", async () => {
    await expect(settleWithin(Promise.resolve(2), 100, () => 0)).resolves.toEqual({ value: 2, timedOut: false })
  })

  it("gives the fallback when not", async () => {
    const result = settleWithin(never(), 100, () => 7)
    vi.advanceTimersByTime(100)
    await expect(result).resolves.toEqual({ value: 7, timedOut: true })
  })
})

describe("unlessAborted", () => {
  it("resolves as the promise does when not aborted", async () => {
    await expect(unlessAborted(Promise.resolve(3), new AbortController().signal, () => {})).resolves.toBe(3)
  })

  it("rejects at once on abort, and discards what arrives later", async () => {
    let open!: (value: number) => void
    const late = new Promise<number>((resolve) => (open = resolve))
    const controller = new AbortController()
    const discarded: number[] = []
    const result = unlessAborted(late, controller.signal, (v) => discarded.push(v))
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: "AbortError" })
    open(9)
    await vi.runAllTimersAsync()
    expect(discarded).toEqual([9])
  })

  it("rejects straight away if already aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(unlessAborted(never(), controller.signal, () => {})).rejects.toMatchObject({ name: "AbortError" })
  })
})
