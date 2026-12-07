import { describe, expect, it } from "vitest"
import { TakeStore } from "./take-store.js"

describe("TakeStore", () => {
  it("serves only the latest take of each line, by hash, until cleared", () => {
    const store = new TakeStore()
    store.put("c1", "old", Uint8Array.of(1))
    store.put("c1", "new", Uint8Array.of(2))
    store.put("c2", "other", Uint8Array.of(3))
    expect(store.get("old")).toBeUndefined()
    expect(store.get("new")).toEqual(Uint8Array.of(2))
    expect(store.get("other")).toEqual(Uint8Array.of(3))
    store.clear()
    expect(store.get("new")).toBeUndefined()
  })
})
