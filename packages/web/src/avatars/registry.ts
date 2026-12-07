/**
 * The avatar part files and how they stack (src/avatars/README.md).
 *
 * Every SVG in ./parts is bundled as text. An avatar is composed from those
 * files only, looked up by validated id, so nothing a peer sends ever ends
 * up in the markup. Editing a part file shows up after a reload, with no
 * code change.
 */

import { DEFAULT_AVATAR, sanitizeAvatar, type AvatarSpec } from "@dubbltake/shared"
import { HAIR_COLORS, SKIN_TONES } from "./catalog"
import { extractGroup } from "./svg-groups"

/** Part files by path, e.g. "./parts/hair/bun.svg". */
export const PART_FILES: Record<string, string> = import.meta.glob("./parts/**/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
})

/** The folder for each part with a file per id, and the groups each file must have. */
export const PART_FOLDERS = {
  shape: { folder: "face", groups: ["face"] },
  hair: { folder: "hair", groups: ["back", "front"] },
  eyes: { folder: "eyes", groups: ["eyes"] },
  mouth: { folder: "mouth", groups: ["mouth"] },
} as const satisfies Partial<Record<keyof AvatarSpec, { folder: string; groups: readonly string[] }>>

export type FilePart = keyof typeof PART_FOLDERS

/** Every face draws this first, then its shape on top. */
export const CORE_FACE_PATH = "./parts/face/_core.svg"

export function partPath(part: FilePart, id: string): string {
  return `./parts/${PART_FOLDERS[part].folder}/${id}.svg`
}

const groupCache = new Map<string, string | null>()

/** One named group of one file, ids stripped, or null if the file or group is missing. Cached. */
export function fileGroup(path: string, group: string): string | null {
  const key = `${path}#${group}`
  let markup = groupCache.get(key)
  if (markup === undefined) {
    const file = PART_FILES[path]
    markup = file === undefined ? null : extractGroup(file, group)
    groupCache.set(key, markup)
  }
  return markup
}

const warned = new Set<string>()

/** A part's group, falling back to the default part's if the file or group is missing. */
function partGroup<P extends FilePart>(part: P, id: AvatarSpec[P], group: string): string {
  const found = fileGroup(partPath(part, id), group)
  if (found !== null) return found
  const key = `${part}/${id}#${group}`
  if (import.meta.env.DEV && !warned.has(key)) {
    warned.add(key)
    console.warn(`[avatars] Missing ${group} group in ${partPath(part, id)}; using the default ${part}.`)
  }
  return fileGroup(partPath(part, DEFAULT_AVATAR[part]), group) ?? ""
}

/**
 * Where a pair of eyes sits on the ladder (src/avatars/README.md, "Layers"),
 * set with `data-slot` on the file's `eyes` group. Without one, eyes are
 * "normal": over the hair front, under a hair's fringe.
 */
export const EYE_SLOTS = ["under-hair", "normal", "over-all"] as const
export type EyeSlot = (typeof EYE_SLOTS)[number]

/** The `data-slot` on an eyes group's own opening tag, or "normal" if it has none or an unknown one. */
export function eyeSlot(markup: string): EyeSlot {
  const open = /^<g\b[^>]*>/.exec(markup)?.[0] ?? ""
  const value = /\sdata-slot\s*=\s*["']([a-z-]+)["']/.exec(open)?.[1]
  return (EYE_SLOTS as readonly string[]).includes(value ?? "") ? (value as EyeSlot) : "normal"
}

/** Equal avatars share one composed string; capped so a long session can't grow it forever. */
const composed = new Map<string, string>()
const MAX_COMPOSED = 500

/**
 * One avatar as a single inline <svg>, drawn up the ladder: shadow, hair
 * back, face outline, face fill, eyes under the hair, hair front, eyes,
 * hair fringe, eyes over everything, mouth. Each pair of eyes is in one of
 * the three eye slots (eyeSlot); a hair's fringe group is optional. Anything not a known id
 * (a bad state from a host, say) is drawn as the default.
 */
export function composeAvatar(avatar: AvatarSpec): string {
  const a = sanitizeAvatar(avatar)
  const key = `${a.shape}|${a.skin}|${a.hair}|${a.hairColor}|${a.eyes}|${a.mouth}`
  const hit = composed.get(key)
  if (hit !== undefined) return hit

  const face = (fileGroup(CORE_FACE_PATH, "face") ?? "") + partGroup("shape", a.shape, "face")
  const back = partGroup("hair", a.hair, "back")
  const front = partGroup("hair", a.hair, "front")
  const outline = `<g class="dt-av-outline">${face}</g>`
  // Optional, so no fallback to the default hair's: most hair has no fringe.
  const fringe = fileGroup(partPath("hair", a.hair), "fringe") ?? ""
  const eyes = partGroup("eyes", a.eyes, "eyes")
  const slot = eyeSlot(eyes)
  const eyesIn = (s: EyeSlot) => (slot === s ? eyes : "")
  const svg =
    `<svg class="dt-av" viewBox="0 0 120 120" aria-hidden="true" focusable="false"` +
    ` style="--av-skin:${SKIN_TONES[a.skin].color};--av-hair:${HAIR_COLORS[a.hairColor].color}">` +
    `<g class="dt-av-shadow" transform="translate(4 4)">${back}${outline}${front}${fringe}</g>` +
    `${back}${outline}<g class="dt-av-fill">${face}</g>` +
    `${eyesIn("under-hair")}${front}${eyesIn("normal")}${fringe}${eyesIn("over-all")}` +
    partGroup("mouth", a.mouth, "mouth") +
    `</svg>`

  if (composed.size >= MAX_COMPOSED) composed.clear()
  composed.set(key, svg)
  return svg
}
