/**
 * What the creator shows for each avatar part id: display names, and the
 * colours of the skin tones and hair colours (tokens in theme/tokens.css).
 * The ids themselves live in @dubbltake/shared (avatar.ts).
 */

import type {
  AvatarEyes,
  AvatarHair,
  AvatarHairColor,
  AvatarMouth,
  AvatarShape,
  AvatarSkin,
  AvatarSpec,
} from "@dubbltake/shared"

export interface Swatch {
  name: string
  /** A CSS colour, usually a token. */
  color: string
}

export const SHAPE_NAMES: Record<AvatarShape, string> = {
  oval: "Oval",
  square: "Square",
}

export const SKIN_TONES: Record<AvatarSkin, Swatch> = {
  paper: { name: "Paper", color: "var(--c-white)" },
  butter: { name: "Butter", color: "var(--c-butter)" },
  porcelain: { name: "Porcelain", color: "var(--c-skin-porcelain)" },
  peach: { name: "Peach", color: "var(--c-skin-peach)" },
  sand: { name: "Sand", color: "var(--c-skin-sand)" },
  caramel: { name: "Caramel", color: "var(--c-skin-caramel)" },
  chestnut: { name: "Chestnut", color: "var(--c-skin-chestnut)" },
  cocoa: { name: "Cocoa", color: "var(--c-skin-cocoa)" },
  mint: { name: "Mint", color: "var(--c-skin-mint)" },
  lilac: { name: "Lilac", color: "var(--c-skin-lilac)" },
  sky: { name: "Sky", color: "var(--c-skin-sky)" },
}

export const HAIR_COLORS: Record<AvatarHairColor, Swatch> = {
  black: { name: "Black", color: "var(--c-hair-black)" },
  brown: { name: "Brown", color: "var(--c-hair-brown)" },
  blonde: { name: "Blonde", color: "var(--c-hair-blonde)" },
  ginger: { name: "Ginger", color: "var(--c-hair-ginger)" },
  grey: { name: "Grey", color: "var(--c-hair-grey)" },
  red: { name: "Red", color: "var(--c-red)" },
  mint: { name: "Mint", color: "var(--c-mint)" },
  blue: { name: "Blue", color: "var(--c-hair-blue)" },
  pink: { name: "Pink", color: "var(--c-hair-pink)" },
  purple: { name: "Purple", color: "var(--c-hair-purple)" },
}

export const HAIR_NAMES: Record<AvatarHair, string> = {
  "side-part": "Side part",
  long: "Long",
  bun: "Bun",
  medusa: "Medusa",
  mohawk: "Mohawk",
  beanie: "Beanie",
  spikes: "Spikes",
  "bowl-cut": "Bowl cut",
  pigtails: "Pigtails",
  quiff: "Quiff",
  bald: "Bald",
  bangs: "Bangs",
  puffs: "Puffs",
  bandana: "Bandana",
  curly: "Curly",
}

export const EYES_NAMES: Record<AvatarEyes, string> = {
  dots: "Dots",
  googly: "Googly",
  sparkly: "Sparkly",
  lashes: "Lashes",
  sleepy: "Sleepy",
  fuming: "Fuming",
  shades: "Shades",
  specs: "Specs",
  cyclops: "Cyclops",
  happy: "Happy",
  dazed: "Dazed",
  unimpressed: "Unimpressed",
  smitten: "Smitten",
  "eye-patch": "Eye patch",
}

export const MOUTH_NAMES: Record<AvatarMouth, string> = {
  "straight-line": "Straight line",
  lipstick: "Lipstick",
  grimace: "Grimace",
  "big-grin": "Big grin",
  smile: "Smile",
  gasp: "Gasp",
  "buck-teeth": "Buck teeth",
  blep: "Blep",
  fangs: "Fangs",
  wobbly: "Wobbly",
  frown: "Frown",
  smirk: "Smirk",
  tache: "Tache",
}

/** Every part's display name, keyed like AvatarSpec. */
export const PART_NAMES: { [K in keyof AvatarSpec]: Record<AvatarSpec[K], string> } = {
  shape: SHAPE_NAMES,
  skin: mapValues(SKIN_TONES, (s) => s.name),
  hair: HAIR_NAMES,
  hairColor: mapValues(HAIR_COLORS, (s) => s.name),
  eyes: EYES_NAMES,
  mouth: MOUTH_NAMES,
}

function mapValues<K extends string, V, W>(record: Record<K, V>, fn: (v: V) => W): Record<K, W> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, fn(v as V)])) as Record<K, W>
}

/** For screen readers: "Oval face, peach skin, brown side part, dots eyes, smile". Expects a sanitized avatar. */
export function describeAvatar(a: AvatarSpec): string {
  const lower = (s: string) => s.toLowerCase()
  const hair = a.hair === "bald" ? "bald" : `${lower(HAIR_COLORS[a.hairColor].name)} ${lower(HAIR_NAMES[a.hair])}`
  return [
    `${SHAPE_NAMES[a.shape]} face`,
    `${lower(SKIN_TONES[a.skin].name)} skin`,
    hair,
    `${lower(EYES_NAMES[a.eyes])} eyes`,
    lower(MOUTH_NAMES[a.mouth]),
  ].join(", ")
}
