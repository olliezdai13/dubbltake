import { describe, expect, it } from "vitest"
import type { DubRef } from "./game-state.js"
import { dubKey } from "./kept-dubs.js"

const dub = (sha256: string): DubRef => ({ playerId: "p", sha256, bytes: 1, sceneStartMs: 0, takeCount: 1, complete: true })

describe("dubKey", () => {
  it("is the same whatever order the cast and takes come in", () => {
    const a = dubKey("s", [{ roleId: "r1", playerId: "a" }, { roleId: "r2", playerId: "b" }], { c1: dub("x"), c2: dub("y") })
    const b = dubKey("s", [{ roleId: "r2", playerId: "b" }, { roleId: "r1", playerId: "a" }], { c2: dub("y"), c1: dub("x") })
    expect(a).toBe(b)
  })

  it("changes with a new take, cast or scene", () => {
    const cast = [{ roleId: "r1", playerId: "a" }]
    const base = dubKey("s", cast, { c1: dub("x") })
    expect(dubKey("s", cast, { c1: dub("z") })).not.toBe(base)
    expect(dubKey("s", [{ roleId: "r1", playerId: "b" }], { c1: dub("x") })).not.toBe(base)
    expect(dubKey("t", cast, { c1: dub("x") })).not.toBe(base)
  })
})
