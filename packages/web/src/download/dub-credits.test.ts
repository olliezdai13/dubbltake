import { describe, expect, it } from "vitest"
import type { RightsRecord, ScenePackage, ThumbnailFile } from "@dubbltake/shared"
import { creditLines, dubFileName, dubTags, fullTitle, withCoverArt } from "./dub-credits"

const rights: RightsRecord = {
  title: "Harbour Lights (1931)",
  sourceUrl: "https://example.org/harbour-lights",
  licence: "PD-US-UK",
  attribution: "Example Studio",
  jurisdictionsChecked: ["US", "UK"],
  dateVerified: "2026-11-07",
}

describe("dubFileName", () => {
  it("names the file after the scene and the local date", () => {
    expect(dubFileName("Harbour Lights: Fog Bank!", new Date(2026, 0, 5, 23, 59))).toBe("harbour-lights-fog-bank-dubbed-2026-01-05.mp4")
  })
})

describe("creditLines", () => {
  it("lists the scene, the film it's from, its attribution, licence and source", () => {
    expect(creditLines({ title: "Fog Bank", rights })).toEqual([
      "Scene: Fog Bank",
      "From: Harbour Lights (1931)",
      "Example Studio",
      "Licence: Public domain (US and UK)",
      "Source: https://example.org/harbour-lights",
    ])
  })

  it("says a non-commercial share-alike scene's terms after its licence", () => {
    expect(creditLines({ title: "Fog Bank", rights: { ...rights, licence: "CC-BY-NC-SA-4.0" } }).slice(3)).toEqual([
      "Licence: CC BY-NC-SA 4.0",
      "Dubs of this scene are shared under the same licence.",
      "Non-commercial use only.",
      "Source: https://example.org/harbour-lights",
    ])
  })

  it("skips an empty attribution", () => {
    expect(creditLines({ title: "Fog Bank", rights: { ...rights, attribution: " " } })).toHaveLength(4)
  })

  it("leaves the film out when the scene's name already says it", () => {
    expect(creditLines({ title: "Harbour Lights: Fog Bank", rights }).slice(0, 2)).toEqual(["Scene: Harbour Lights: Fog Bank", "Example Studio"])
  })

  it("takes the film from the scene's source over its rights record", () => {
    expect(creditLines({ title: "Fog Bank", source: "Night Ferry", rights })[1]).toBe("From: Night Ferry")
  })

  it("names the film of a scene with a source but no rights record", () => {
    expect(creditLines({ title: "My scene", source: "Night Ferry" })).toEqual([
      "Scene: My scene",
      "From: Night Ferry",
      "This scene has no rights record, so there's no attribution to show.",
    ])
  })

  it("says so when a scene has no rights record", () => {
    expect(creditLines({ title: "My scene" })[0]).toBe("Scene: My scene")
    expect(creditLines({ title: "My scene" })).toHaveLength(2)
  })
})

describe("dubTags", () => {
  it("puts the credits in the file, and no player names", () => {
    const date = new Date(2026, 10, 10)
    const tags = dubTags({ title: "Fog Bank", rights }, date)
    expect(tags.title).toBe("Harbour Lights (1931): Fog Bank (dubbed)")
    expect(tags.description).toContain("Licence: Public domain (US and UK)")
    expect(tags.comment).toContain("Source: https://example.org/harbour-lights")
    expect(tags.date).toBe(date)
  })

  it("puts a non-commercial scene's terms in the file", () => {
    const tags = dubTags({ title: "Fog Bank", rights: { ...rights, licence: "CC-BY-NC-4.0" } }, new Date(2026, 10, 30))
    expect(tags.description).toContain("Non-commercial use only.")
    expect(tags.comment).toContain("Non-commercial use only.")
  })
})

describe("fullTitle", () => {
  it("is the film and the scene, or just the scene when there's no film or it's already in the name", () => {
    expect(fullTitle({ title: "Fog Bank", rights })).toBe("Harbour Lights (1931): Fog Bank")
    expect(fullTitle({ title: "Harbour Lights: Fog Bank", rights })).toBe("Harbour Lights: Fog Bank")
    expect(fullTitle({ title: "My scene" })).toBe("My scene")
    expect(fullTitle({ title: "My scene", source: "Night Ferry" })).toBe("Night Ferry: My scene")
  })
})

describe("withCoverArt", () => {
  const tags = dubTags({ title: "Fog Bank", rights }, new Date(2026, 10, 25))
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
  const thumbnail = { file: "thumbnail.jpg", type: "image/jpeg", sha256: "d".repeat(64), bytes: 4, width: 480, height: 270, atMs: 1000 } as ThumbnailFile
  const scene = (withThumbnail: boolean) =>
    ({
      manifest: withThumbnail ? { thumbnail } : {},
      files: new Map(withThumbnail ? [[thumbnail.sha256, jpeg]] : []),
    }) as unknown as ScenePackage

  it("puts the scene's thumbnail on the file as its front cover", () => {
    expect(withCoverArt(tags, scene(true)).images).toEqual([{ data: jpeg, mimeType: "image/jpeg", kind: "coverFront", name: "thumbnail.jpg" }])
  })

  it("leaves a scene without a thumbnail with no cover", () => {
    expect(withCoverArt(tags, scene(false))).toBe(tags)
  })
})
