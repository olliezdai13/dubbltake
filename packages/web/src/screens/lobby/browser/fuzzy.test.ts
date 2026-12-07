import { describe, expect, it } from "vitest"
import { distance, fuzzyMatch, words } from "./fuzzy"

describe("words", () => {
  it("drops case, accents and punctuation", () => {
    expect(words("  Café: The Lighthouse-Keeper's Night! ")).toEqual(["cafe", "the", "lighthouse", "keeper", "s", "night"])
  })
})

describe("distance", () => {
  it("counts edits, with a swap as one", () => {
    expect(distance("harbour", "harbour")).toBe(0)
    expect(distance("harbour", "harbor")).toBe(1)
    expect(distance("fgo", "fog")).toBe(1)
    expect(distance("kitten", "sitting")).toBe(3)
  })

  it("gives up past the most it was asked about", () => {
    expect(distance("abcdef", "uvwxyz", 1)).toBe(2)
  })
})

describe("fuzzyMatch", () => {
  const title = "The Lighthouse Keeper's Very Long Night"

  it("matches everything when nothing is typed", () => {
    expect(fuzzyMatch("  ", title)).toBe(true)
  })

  it("matches word starts and, from 3 letters, the inside of words", () => {
    expect(fuzzyMatch("light", title)).toBe(true)
    expect(fuzzyMatch("house", title)).toBe(true)
    expect(fuzzyMatch("ou", title)).toBe(false)
  })

  it("needs every word typed, in any order", () => {
    expect(fuzzyMatch("night keeper", title)).toBe(true)
    expect(fuzzyMatch("night picnic", title)).toBe(false)
  })

  it("forgives a typo in longer words, and two in long ones", () => {
    expect(fuzzyMatch("niht", title)).toBe(true)
    expect(fuzzyMatch("lihgthuose", title)).toBe(true)
    expect(fuzzyMatch("nite", title)).toBe(false)
    expect(fuzzyMatch("lgt", title)).toBe(false)
  })

  it("matches across a space the title doesn't have, or the other way round", () => {
    expect(fuzzyMatch("light house", title)).toBe(true)
    expect(fuzzyMatch("verylong", title)).toBe(true)
  })

  it("ignores case and accents", () => {
    expect(fuzzyMatch("CAFE", "Café Royale")).toBe(true)
    expect(fuzzyMatch("café", "Cafe Royale")).toBe(true)
  })
})
