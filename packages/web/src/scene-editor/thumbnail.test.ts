import { describe, expect, it } from "vitest"
import { thumbnailSize } from "./thumbnail"

describe("thumbnailSize", () => {
  it("fits a wide video into 480x270, keeping its shape", () => {
    expect(thumbnailSize(1920, 1080)).toEqual({ width: 480, height: 270 })
    expect(thumbnailSize(1920, 800)).toEqual({ width: 480, height: 200 })
  })

  it("fits a tall video by its height", () => {
    expect(thumbnailSize(1080, 1920)).toEqual({ width: 152, height: 270 })
  })

  it("never makes a small video bigger", () => {
    expect(thumbnailSize(320, 180)).toEqual({ width: 320, height: 180 })
  })
})
