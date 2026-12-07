/**
 * What a downloaded dub is called and the credits it carries: the scene's name,
 * the film it's from and its rights record, shown next to the download and
 * written into the file's metadata, with the scene's thumbnail as its cover
 * art. Players' names are left out of the file, since it may be shared further
 * than the room.
 */

import { sceneSource } from "../screens/scene-source"
import { LICENCES, licenceTerms, sceneSourceTitle, slugify, THUMBNAIL, thumbnailOf, type SceneManifest, type ScenePackage } from "@dubbltake/shared"

/** What the credits are made from: the scene's name, the film it's from and its rights record. */
export type CreditedScene = Pick<SceneManifest, "title" | "source" | "rights">

export const DUB_EXTENSION = ".mp4"

/** e.g. "the-general-dubbed-2026-11-10.mp4", by the local date. */
export function dubFileName(sceneTitle: string, date: Date): string {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-")
  return `${slugify(sceneTitle)}-dubbed-${day}${DUB_EXTENSION}`
}

/** The scene's credits, one line each, for the screen and the file. */
export function creditLines(scene: CreditedScene): string[] {
  const { title, rights } = scene
  const source = sceneSource(title, sceneSourceTitle(scene))
  const lines = source ? [`Scene: ${title}`, `From: ${source}`] : [`Scene: ${title}`]
  if (!rights) return [...lines, "This scene has no rights record, so there's no attribution to show."]
  if (rights.attribution.trim()) lines.push(rights.attribution.trim())
  const licence = LICENCES[rights.licence]
  lines.push(`Licence: ${licence.name}`, ...licenceTerms(licence), `Source: ${rights.sourceUrl}`)
  return lines
}

/** The film and the scene, e.g. "Harbour Lights (1931): Fog Bank", or just the scene's name when that already says it or there's no film. */
export function fullTitle(scene: CreditedScene): string {
  const source = sceneSource(scene.title, sceneSourceTitle(scene))
  return source ? `${source}: ${scene.title}` : scene.title
}

/** Metadata tags for the file (a subset of mediabunny's MetadataTags). */
export interface DubTags {
  title: string
  description: string
  comment: string
  date: Date
  /** Cover art: the scene's thumbnail, for players and file browsers to show. Absent for scenes without one. */
  images?: { data: Uint8Array; mimeType: string; kind: "coverFront"; name: string }[]
}

export function dubTags(scene: CreditedScene, date: Date): DubTags {
  const credits = creditLines(scene)
  return {
    title: `${fullTitle(scene)} (dubbed)`,
    description: credits.join("\n"),
    comment: [...credits, "Dubbed with friends on dubbltake.io."].join("\n"),
    date,
  }
}

/** The tags with the scene's thumbnail as cover art, when it has one. */
export function withCoverArt(tags: DubTags, scene: ScenePackage): DubTags {
  const data = thumbnailOf(scene)
  return data ? { ...tags, images: [{ data, mimeType: THUMBNAIL.type, kind: "coverFront", name: THUMBNAIL.file }] } : tags
}
