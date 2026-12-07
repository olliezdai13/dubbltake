/**
 * Head avatars.
 *
 * An avatar is six part ids. They go over the network and into the browser's
 * storage, so the lists are append-only: never rename or remove an id, only add
 * new ones to the end. The web package maps each id to its own bundled SVG file
 * and colour; shared code knows ids only.
 */

export const AVATAR_SHAPES = ["oval", "square"] as const

export const AVATAR_SKINS = [
  "paper", "butter", "porcelain", "peach", "sand", "caramel", "chestnut", "cocoa", "mint", "lilac", "sky",
] as const

export const AVATAR_HAIRS = [
  "side-part", "long", "bun", "medusa", "mohawk", "beanie", "spikes", "bowl-cut", "pigtails", "quiff", "bald", "bangs",
  "puffs", "bandana", "curly",
] as const

export const AVATAR_HAIR_COLORS = [
  "black", "brown", "blonde", "ginger", "grey", "red", "mint", "blue", "pink", "purple",
] as const

export const AVATAR_EYES = [
  "dots", "googly", "sparkly", "lashes", "sleepy", "fuming", "shades", "specs", "cyclops", "happy", "dazed",
  "unimpressed", "smitten", "eye-patch",
] as const

export const AVATAR_MOUTHS = [
  "straight-line", "lipstick", "grimace", "big-grin", "smile", "gasp", "buck-teeth", "blep", "fangs", "wobbly",
  "frown", "smirk", "tache",
] as const

export type AvatarShape = (typeof AVATAR_SHAPES)[number]
export type AvatarSkin = (typeof AVATAR_SKINS)[number]
export type AvatarHair = (typeof AVATAR_HAIRS)[number]
export type AvatarHairColor = (typeof AVATAR_HAIR_COLORS)[number]
export type AvatarEyes = (typeof AVATAR_EYES)[number]
export type AvatarMouth = (typeof AVATAR_MOUTHS)[number]

export interface AvatarSpec {
  shape: AvatarShape
  skin: AvatarSkin
  hair: AvatarHair
  hairColor: AvatarHairColor
  eyes: AvatarEyes
  mouth: AvatarMouth
}

/** Each field's list of ids, keyed like AvatarSpec. */
export const AVATAR_PARTS: { readonly [K in keyof AvatarSpec]: readonly AvatarSpec[K][] } = {
  shape: AVATAR_SHAPES,
  skin: AVATAR_SKINS,
  hair: AVATAR_HAIRS,
  hairColor: AVATAR_HAIR_COLORS,
  eyes: AVATAR_EYES,
  mouth: AVATAR_MOUTHS,
}

export const AVATAR_FIELDS = Object.keys(AVATAR_PARTS) as (keyof AvatarSpec)[]

export const DEFAULT_AVATAR: AvatarSpec = Object.freeze({
  shape: "oval",
  skin: "peach",
  hair: "side-part",
  hairColor: "brown",
  eyes: "dots",
  mouth: "smile",
})

function pickField<K extends keyof AvatarSpec>(field: K, value: unknown): AvatarSpec[K] {
  const ids = AVATAR_PARTS[field] as readonly unknown[]
  return ids.includes(value) ? (value as AvatarSpec[K]) : DEFAULT_AVATAR[field]
}

/**
 * A valid avatar from anything: each known id is kept, and each missing or
 * unknown field gets its default. Extra fields are dropped. Never throws.
 */
export function sanitizeAvatar(value: unknown): AvatarSpec {
  const source: Record<string, unknown> = {}
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    for (const field of AVATAR_FIELDS) {
      try {
        // Own data properties only: no prototype lookups or getters from odd input.
        const desc = Object.getOwnPropertyDescriptor(value, field)
        if (desc && "value" in desc) source[field] = desc.value
      } catch {
        // A proxy or similar that throws counts as missing.
      }
    }
  }
  return {
    shape: pickField("shape", source.shape),
    skin: pickField("skin", source.skin),
    hair: pickField("hair", source.hair),
    hairColor: pickField("hairColor", source.hairColor),
    eyes: pickField("eyes", source.eyes),
    mouth: pickField("mouth", source.mouth),
  }
}

/** A whole new random avatar: every part, face shape included. */
export function randomAvatar(random: () => number = Math.random): AvatarSpec {
  const pick = <T>(ids: readonly T[]): T => ids[Math.max(0, Math.min(ids.length - 1, Math.floor(random() * ids.length)))] as T
  return {
    shape: pick(AVATAR_SHAPES),
    skin: pick(AVATAR_SKINS),
    hair: pick(AVATAR_HAIRS),
    hairColor: pick(AVATAR_HAIR_COLORS),
    eyes: pick(AVATAR_EYES),
    mouth: pick(AVATAR_MOUTHS),
  }
}

/** Whether two avatars are the same, field by field. */
export function sameAvatar(a: AvatarSpec, b: AvatarSpec): boolean {
  return AVATAR_FIELDS.every((field) => a[field] === b[field])
}
