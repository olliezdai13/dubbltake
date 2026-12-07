import { describe, expect, it } from "vitest"
import { fileBaseName } from "./file-name"

describe("fileBaseName", () => {
  it("keeps the title as typed", () => {
    expect(fileBaseName("The Night Ferry", "r_x")).toBe("The Night Ferry")
  })

  it("drops characters file systems refuse", () => {
    expect(fileBaseName('  Harbour Lights: "Dockside" / take 2?  ', "r_x")).toBe("Harbour Lights Dockside take 2")
  })

  it("trims dots that would hide or break the file", () => {
    expect(fileBaseName("...Scene...", "r_x")).toBe("Scene")
  })

  it("falls back when nothing usable is left", () => {
    expect(fileBaseName(" ?*: ", "r_x")).toBe("r_x")
  })
})
