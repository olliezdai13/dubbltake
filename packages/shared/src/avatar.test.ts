import { describe, expect, it } from "vitest"
import {
  AVATAR_FIELDS,
  AVATAR_PARTS,
  AVATAR_SHAPES,
  DEFAULT_AVATAR,
  randomAvatar,
  sameAvatar,
  sanitizeAvatar,
  type AvatarSpec,
} from "./avatar.js"

const valid: AvatarSpec = { shape: "square", skin: "cocoa", hair: "medusa", hairColor: "purple", eyes: "shades", mouth: "tache" }

describe("avatar part lists", () => {
  it("has six fields, each a non-empty list of distinct kebab-case ids that includes its default", () => {
    expect(AVATAR_FIELDS).toEqual(["shape", "skin", "hair", "hairColor", "eyes", "mouth"])
    for (const field of AVATAR_FIELDS) {
      const ids = AVATAR_PARTS[field]
      expect(ids.length).toBeGreaterThan(0)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/)
      expect(ids).toContain(DEFAULT_AVATAR[field])
    }
  })

  it("keeps the first ids in place (the lists are append-only)", () => {
    expect(AVATAR_SHAPES.slice(0, 2)).toEqual(["oval", "square"])
    expect(AVATAR_PARTS.hair[0]).toBe("side-part")
    expect(AVATAR_PARTS.mouth[0]).toBe("straight-line")
  })
})

describe("sanitizeAvatar", () => {
  it("passes a valid avatar through unchanged", () => {
    expect(sanitizeAvatar(valid)).toEqual(valid)
    expect(sanitizeAvatar(DEFAULT_AVATAR)).toEqual(DEFAULT_AVATAR)
  })

  it("replaces each missing or unknown field with its default, keeping the rest", () => {
    expect(sanitizeAvatar({ ...valid, hair: "afro" })).toEqual({ ...valid, hair: DEFAULT_AVATAR.hair })
    expect(sanitizeAvatar({ shape: "square" })).toEqual({ ...DEFAULT_AVATAR, shape: "square" })
    expect(sanitizeAvatar({ ...valid, eyes: 3, mouth: null, skin: ["peach"] })).toEqual({
      ...valid,
      eyes: DEFAULT_AVATAR.eyes,
      mouth: DEFAULT_AVATAR.mouth,
      skin: DEFAULT_AVATAR.skin,
    })
  })

  it("gives the default for non-objects and old emoji avatars", () => {
    for (const bad of [undefined, null, 0, true, "🐸", "oval", [], ["oval"], () => valid]) {
      expect(sanitizeAvatar(bad)).toEqual(DEFAULT_AVATAR)
    }
  })

  it("drops extra fields, ignores inherited ones and handles huge strings", () => {
    const out = sanitizeAvatar({ ...valid, svg: "<svg onload=alert(1)>", __proto__: { hair: "bun" } })
    expect(out).toEqual(valid)
    expect(Object.keys(out).sort()).toEqual([...AVATAR_FIELDS].sort())
    expect(sanitizeAvatar(Object.create({ hair: "bun" }))).toEqual(DEFAULT_AVATAR)
    expect(sanitizeAvatar({ ...valid, hair: "x".repeat(1_000_000) })).toEqual({ ...valid, hair: DEFAULT_AVATAR.hair })
  })

  it("never throws, even on getters and proxies that throw", () => {
    const getter = Object.defineProperty({}, "hair", { enumerable: true, get: () => { throw new Error("boom") } })
    expect(sanitizeAvatar(getter)).toEqual(DEFAULT_AVATAR)
    const proxy = new Proxy({}, { getOwnPropertyDescriptor: () => { throw new Error("boom") } })
    expect(sanitizeAvatar(proxy)).toEqual(DEFAULT_AVATAR)
  })

  it("returns a fresh object, not the input", () => {
    const input = { ...valid }
    expect(sanitizeAvatar(input)).not.toBe(input)
  })
})

describe("randomAvatar", () => {
  it("is always valid", () => {
    for (let i = 0; i < 200; i++) {
      const a = randomAvatar()
      expect(sanitizeAvatar(a)).toEqual(a)
    }
  })

  it("can reach the first and last id of every list", () => {
    const first = randomAvatar(() => 0)
    const last = randomAvatar(() => 0.999999)
    for (const field of AVATAR_FIELDS) {
      const ids = AVATAR_PARTS[field]
      expect(first[field]).toBe(ids[0])
      expect(last[field]).toBe(ids[ids.length - 1])
    }
  })

  it("stays valid with an out-of-range random", () => {
    expect(sanitizeAvatar(randomAvatar(() => 1))).toEqual(randomAvatar(() => 1))
    expect(sanitizeAvatar(randomAvatar(() => -1))).toEqual(randomAvatar(() => -1))
  })
})

describe("sameAvatar", () => {
  it("compares field by field", () => {
    expect(sameAvatar(valid, { ...valid })).toBe(true)
    expect(sameAvatar(valid, { ...valid, mouth: "smile" })).toBe(false)
  })
})
