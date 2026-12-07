import { describe, expect, it } from "vitest"
import { sceneSource } from "./scene-source"

describe("sceneSource", () => {
  it("is the source title, trimmed", () => {
    expect(sceneSource("The Diner Standoff", "  Harbour Lights (1931) ")).toBe("Harbour Lights (1931)")
  })

  it("is null with no source title", () => {
    expect(sceneSource("The Diner Standoff", undefined)).toBeNull()
    expect(sceneSource("The Diner Standoff", "  ")).toBeNull()
  })

  it("is null when the name already has the film in it, year or not, so it isn't said twice", () => {
    expect(sceneSource("Harbour Lights: Fog Bank", "Harbour Lights (1931)")).toBeNull()
    expect(sceneSource("harbour lights - fog bank", "Harbour Lights")).toBeNull()
  })

  it("only counts whole words", () => {
    expect(sceneSource("Lighthouse Keepers", "Lighthouse Keeper")).toBe("Lighthouse Keeper")
  })
})
