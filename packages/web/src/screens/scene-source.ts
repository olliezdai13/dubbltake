/**
 * The film or show a scene is cut from (its rights record's source title),
 * shown as a small line of its own over the scene's name wherever that
 * appears, so the name itself can stay short ("The Diner Standoff", not
 * "Harbour Lights (1931): The Diner Standoff"). Pure.
 */

import { words } from "./lobby/browser/fuzzy"

/**
 * The source title to show over a scene's name, or null: none recorded,
 * or the name already says it (scenes named before the two were kept
 * apart), so it isn't shown twice.
 */
export function sceneSource(sceneTitle: string, sourceTitle: string | null | undefined): string | null {
  const source = sourceTitle?.trim()
  if (!source) return null
  const name = ` ${words(sceneTitle).join(" ")} `
  const film = words(source.replace(/\(\s*\d{4}\s*\)/g, "")).join(" ")
  return film && name.includes(` ${film} `) ? null : source
}
