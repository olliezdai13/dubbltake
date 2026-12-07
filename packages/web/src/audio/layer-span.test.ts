import { describe, expect, it } from "vitest"
import { layerSpan } from "./layer-span"

const buffer = (duration: number) => ({ duration })

describe("layerSpan", () => {
  it("plays a stem from the range start", () => {
    expect(layerSpan({ buffer: buffer(60), sceneOffset: 0 }, 10, 20)).toEqual({ from: 10, offset: 10, duration: 10 })
  })

  it("plays a take from its own start, to its end", () => {
    expect(layerSpan({ buffer: buffer(3), sceneOffset: 12 }, 0, 60)).toEqual({ from: 12, offset: 0, duration: 3 })
  })

  it("picks a take up part way through when the range starts inside it", () => {
    expect(layerSpan({ buffer: buffer(3), sceneOffset: 12 }, 13, 60)).toEqual({ from: 13, offset: 1, duration: 2 })
  })

  it("keeps a slice of a stem to its from and to", () => {
    expect(layerSpan({ buffer: buffer(60), sceneOffset: 0, from: 5, to: 8 }, 0, 60)).toEqual({ from: 5, offset: 5, duration: 3 })
  })

  it("stops at the range end", () => {
    expect(layerSpan({ buffer: buffer(3), sceneOffset: 58 }, 0, 60)).toEqual({ from: 58, offset: 0, duration: 2 })
  })

  it("never starts before the buffer does, even if `from` is earlier", () => {
    expect(layerSpan({ buffer: buffer(3), sceneOffset: 10, from: 8 }, 0, 60)).toEqual({ from: 10, offset: 0, duration: 3 })
  })

  it("is null when none of the layer is in the range", () => {
    expect(layerSpan({ buffer: buffer(3), sceneOffset: 12 }, 20, 30)).toBeNull()
    expect(layerSpan({ buffer: buffer(60), sceneOffset: 0, from: 5, to: 5 }, 0, 60)).toBeNull()
  })
})
