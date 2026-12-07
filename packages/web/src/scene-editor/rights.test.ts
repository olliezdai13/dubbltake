import { describe, expect, it } from "vitest"
import { draftFrom, finishRights, type RightsDraft } from "./rights"

const SOURCE = " Harbour  Lights "

const filled: RightsDraft = {
  licence: "CC-BY-4.0",
  sourceUrl: " https://example.org/harbour ",
  attribution: " Example Studio. Voices removed. ",
  jurisdictionsChecked: ["US", "UK"],
  dateVerified: "2026-11-25",
}

describe("finishRights", () => {
  it("gives no record when no licence is picked, whatever else is typed", () => {
    expect(finishRights({ ...filled, licence: "" }, SOURCE)).toEqual({})
  })

  it("tidies a complete record", () => {
    expect(finishRights(filled, SOURCE).rights).toEqual({
      licence: "CC-BY-4.0",
      title: "Harbour Lights",
      sourceUrl: "https://example.org/harbour",
      attribution: "Example Studio. Voices removed.",
      jurisdictionsChecked: ["US", "UK"],
      dateVerified: "2026-11-25",
    })
  })

  it("says everything that's missing", () => {
    const { problem } = finishRights({ ...filled, sourceUrl: "example.org", attribution: "" }, " ")
    expect(problem).toBe("Rights need a Source title (next to the scene's name), a source link (https://...) and the credit this licence asks for, or set Licence to None.")
  })

  it("asks a non-commercial licence for a credit, like CC BY", () => {
    expect(finishRights({ ...filled, licence: "CC-BY-NC-SA-4.0", attribution: "" }, SOURCE).problem).toContain("the credit this licence asks for")
    expect(finishRights({ ...filled, licence: "CC-BY-NC-4.0" }, SOURCE).rights?.licence).toBe("CC-BY-NC-4.0")
  })

  it("lets public domain and CC0 go without a credit", () => {
    expect(finishRights({ ...filled, licence: "CC0-1.0", attribution: "" }, SOURCE).rights?.attribution).toBe("")
    expect(finishRights({ ...filled, licence: "PD-US-UK", attribution: "" }, SOURCE).problem).toBeUndefined()
  })
})

describe("draftFrom", () => {
  it("starts empty, checked for the US and UK today", () => {
    expect(draftFrom(undefined)).toMatchObject({ licence: "", jurisdictionsChecked: ["US", "UK"] })
  })

  it("round-trips a record", () => {
    const rights = finishRights(filled, SOURCE).rights!
    expect(finishRights(draftFrom(rights), rights.title).rights).toEqual(rights)
  })
})
