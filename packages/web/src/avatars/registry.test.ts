import { AVATAR_PARTS, DEFAULT_AVATAR, randomAvatar, type AvatarSpec } from "@dubbltake/shared"
import { describe, expect, it } from "vitest"
import { describeAvatar, HAIR_COLORS, PART_NAMES, SKIN_TONES } from "./catalog"
import { composeAvatar, CORE_FACE_PATH, eyeSlot, fileGroup, PART_FILES, PART_FOLDERS, partPath, type FilePart } from "./registry"
import { extractGroup } from "./svg-groups"

const FILE_PARTS = Object.keys(PART_FOLDERS) as FilePart[]

describe("part files", () => {
  it("has a file with the required groups for every id in every list", () => {
    for (const part of FILE_PARTS) {
      for (const id of AVATAR_PARTS[part]) {
        const path = partPath(part, id)
        expect(PART_FILES[path], path).toBeDefined()
        for (const group of PART_FOLDERS[part].groups) expect(fileGroup(path, group), `${path}#${group}`).not.toBeNull()
      }
    }
    expect(fileGroup(CORE_FACE_PATH, "face")).not.toBeNull()
  })

  it("has an id for every file (except those starting with _)", () => {
    const folderPart = Object.fromEntries(FILE_PARTS.map((p) => [PART_FOLDERS[p].folder, p]))
    const paths = Object.keys(PART_FILES)
    expect(paths.length).toBeGreaterThan(0)
    for (const path of paths) {
      const [, folder, file] = /^\.\/parts\/(?:([^/]+)\/)?([^/]+)\.svg$/.exec(path) ?? []
      if (file?.startsWith("_")) continue
      const part = folderPart[folder ?? ""]
      expect(part, `${path} is in a part folder`).toBeDefined()
      expect(AVATAR_PARTS[part as FilePart] as readonly string[], path).toContain(file)
    }
  })

  it("uses only known eye slots, and fringe groups only in hair files", () => {
    for (const [path, svg] of Object.entries(PART_FILES)) {
      for (const [, slot] of svg.matchAll(/data-slot="([^"]*)"/g)) {
        expect(path, `${path} has data-slot`).toMatch(/^\.\/parts\/eyes\//)
        expect(["under-hair", "over-all"], path).toContain(slot)
      }
      if (/<g\b[^>]*\sid="fringe"/.test(svg)) expect(path).toMatch(/^\.\/parts\/hair\//)
    }
  })

  it("draws every file on the 120 canvas", () => {
    for (const [path, svg] of Object.entries(PART_FILES)) expect(svg, path).toMatch(/viewBox="0 0 120 120"/)
  })

  it("uses plain canvas coordinates, with no transforms", () => {
    for (const [path, svg] of Object.entries(PART_FILES)) expect(svg, path).not.toMatch(/\btransform\s*=/)
  })

  it("draws the same cranium above the eye line in every face file, and no ears", () => {
    const cranium = "M28 64A32 38 0 0 1 92 64"
    for (const path of Object.keys(PART_FILES).filter((p) => p.startsWith("./parts/face/"))) {
      const shapes = [...fileGroup(path, "face")!.matchAll(/<(path|circle|ellipse|rect)\b[^>]*>/g)]
      expect(shapes.map(([, tag]) => tag), path).toEqual(["path"])
      expect(shapes[0][0], path).toContain(`d="${cranium}`)
    }
  })

  it("has only .face shapes in the face files", () => {
    const faces = Object.keys(PART_FILES).filter((p) => p.startsWith("./parts/face/"))
    expect(faces).toContain(CORE_FACE_PATH)
    for (const path of faces) {
      const group = fileGroup(path, "face")!
      const shapes = [...group.matchAll(/<(?!\/)(\w+)\b([^>]*)>/g)].filter(([, tag]) => tag !== "g")
      expect(shapes.length, path).toBeGreaterThan(0)
      for (const [tag, , attrs] of shapes) expect(attrs, `${path}: ${tag}`).toMatch(/\bclass="[^"]*\bface\b/)
    }
  })

  it("has a display name and colour for every id", () => {
    for (const part of Object.keys(AVATAR_PARTS) as (keyof AvatarSpec)[]) {
      const names = PART_NAMES[part] as Record<string, string>
      for (const id of AVATAR_PARTS[part]) expect(names[id], `${part}/${id}`).toBeTruthy()
    }
    for (const id of AVATAR_PARTS.skin) expect(SKIN_TONES[id].color).toMatch(/^var\(--c-[a-z-]+\)$/)
    for (const id of AVATAR_PARTS.hairColor) expect(HAIR_COLORS[id].color).toMatch(/^var\(--c-[a-z-]+\)$/)
  })
})

describe("eyeSlot", () => {
  it("reads data-slot from the eyes group's own tag, else normal", () => {
    expect(eyeSlot(`<g data-slot="under-hair"><path/></g>`)).toBe("under-hair")
    expect(eyeSlot(`<g class="x" data-slot='over-all'/>`)).toBe("over-all")
    expect(eyeSlot(`<g><g data-slot="over-all"/></g>`)).toBe("normal")
    expect(eyeSlot(`<g data-slot="sideways"/>`)).toBe("normal")
    expect(eyeSlot("")).toBe("normal")
  })
})

describe("extractGroup", () => {
  const svg = `<svg viewBox="0 0 120 120"><g id="back" transform="translate(10 10)"><g id="inner"><circle id="c" r="1"/></g><path d="M0 0"/></g><g id='front'/></svg>`

  it("returns the whole group, nested groups included, with every id removed", () => {
    expect(extractGroup(svg, "back")).toBe(`<g transform="translate(10 10)"><g><circle r="1"/></g><path d="M0 0"/></g>`)
  })

  it("handles self-closing groups, single quotes and missing groups", () => {
    expect(extractGroup(svg, "front")).toBe("<g/>")
    expect(extractGroup(svg, "mouth")).toBeNull()
    expect(extractGroup(svg, "bac")).toBeNull()
  })
})

describe("composeAvatar", () => {
  const all = [DEFAULT_AVATAR, ...Array.from({ length: 40 }, () => randomAvatar())]

  it("has no id attributes", () => {
    for (const a of all) expect(composeAvatar(a)).not.toMatch(/\sid\s*=/)
  })

  it("is the same for equal avatars", () => {
    const a = randomAvatar()
    expect(composeAvatar({ ...a })).toBe(composeAvatar(a))
  })

  it("draws in order: shadow, hair back, face outline, face fill, hair front, eyes, mouth", () => {
    const a: AvatarSpec = { ...DEFAULT_AVATAR, hair: "long", shape: "square" }
    const back = fileGroup(partPath("hair", "long"), "back")!
    const front = fileGroup(partPath("hair", "long"), "front")!
    // The core face first, then the shape on top, in both face passes.
    const face = fileGroup(CORE_FACE_PATH, "face")! + fileGroup(partPath("shape", "square"), "face")!
    const eyes = fileGroup(partPath("eyes", a.eyes), "eyes")!
    const mouth = fileGroup(partPath("mouth", a.mouth), "mouth")!
    const outline = `<g class="dt-av-outline">${face}</g>`
    const svg = composeAvatar(a)
    expect(svg.slice(svg.indexOf(">") + 1)).toBe(
      `<g class="dt-av-shadow" transform="translate(4 4)">${back}${outline}${front}</g>` +
        `${back}${outline}<g class="dt-av-fill">${face}</g>${front}${eyes}${mouth}</svg>`,
    )
  })

  it("climbs the ladder: eyes under the hair, hair front, eyes, fringe, eyes over all, mouth", () => {
    const front = fileGroup(partPath("hair", "bangs"), "front")!
    const fringe = fileGroup(partPath("hair", "bangs"), "fringe")!
    const mouth = fileGroup(partPath("mouth", DEFAULT_AVATAR.mouth), "mouth")!
    const draw = (eyes: AvatarSpec["eyes"]) => composeAvatar({ ...DEFAULT_AVATAR, hair: "bangs", eyes })
    const e = (id: AvatarSpec["eyes"]) => fileGroup(partPath("eyes", id), "eyes")!
    expect(draw("eye-patch").endsWith(`${e("eye-patch")}${front}${fringe}${mouth}</svg>`)).toBe(true)
    expect(draw("dots").endsWith(`${front}${e("dots")}${fringe}${mouth}</svg>`)).toBe(true)
    expect(draw("specs").endsWith(`${front}${fringe}${e("specs")}${mouth}</svg>`)).toBe(true)
  })

  it("draws hair with no fringe group in one piece, with no default hair's fringe", () => {
    const a: AvatarSpec = { ...DEFAULT_AVATAR, hair: "long" }
    const front = fileGroup(partPath("hair", "long"), "front")!
    const eyes = fileGroup(partPath("eyes", a.eyes), "eyes")!
    expect(fileGroup(partPath("hair", "long"), "fringe")).toBeNull()
    expect(composeAvatar(a)).toContain(`${front}${eyes}`)
  })

  it("contains no text from outside the bundled files", () => {
    const hostile = {
      shape: `"><script>alert(1)</script>`,
      skin: "red;background:url(x)",
      hair: "../../secret",
      hairColor: "</svg><img src=x onerror=alert(1)>",
      eyes: "dots\" onload=\"x",
      mouth: "constructor",
    } as unknown as AvatarSpec
    const svg = composeAvatar(hostile)
    expect(svg).toBe(composeAvatar(DEFAULT_AVATAR))
    for (const value of Object.values(hostile)) expect(svg).not.toContain(value)
    expect(svg).not.toMatch(/<script|onerror|onload/i)
    expect(composeAvatar({ ...DEFAULT_AVATAR, hair: "__proto__" } as unknown as AvatarSpec)).toBe(composeAvatar(DEFAULT_AVATAR))
  })

  it("only uses markup from the part files, plus its own wrapper", () => {
    const svg = composeAvatar(DEFAULT_AVATAR)
    let rest = svg
    for (const part of FILE_PARTS) {
      for (const group of PART_FOLDERS[part].groups) rest = rest.split(fileGroup(partPath(part, DEFAULT_AVATAR[part]), group)!).join("")
    }
    rest = rest.split(fileGroup(CORE_FACE_PATH, "face")!).join("")
    expect(rest).toBe(
      `<svg class="dt-av" viewBox="0 0 120 120" aria-hidden="true" focusable="false" style="--av-skin:${SKIN_TONES.peach.color};--av-hair:${HAIR_COLORS.brown.color}">` +
        `<g class="dt-av-shadow" transform="translate(4 4)"><g class="dt-av-outline"></g></g>` +
        `<g class="dt-av-outline"></g><g class="dt-av-fill"></g></svg>`,
    )
  })
})

describe("describeAvatar", () => {
  it("reads like a short description", () => {
    expect(describeAvatar(DEFAULT_AVATAR)).toBe("Oval face, peach skin, brown side part, dots eyes, smile")
    expect(describeAvatar({ ...DEFAULT_AVATAR, hair: "bald", mouth: "big-grin" })).toBe("Oval face, peach skin, bald, dots eyes, big grin")
  })
})
