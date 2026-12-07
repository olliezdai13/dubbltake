/**
 * The scene's rights record as the editor's Rights panel holds it: plain
 * strings while typing, checked into a RightsRecord on export. Only starter
 * scenes need one; with no licence picked, the scene has none. The record's
 * title is the scene's Source title, typed next to its name, not in the panel.
 */

import { LICENCES, oneLine, type LicenceId, type RightsRecord } from "@dubbltake/shared"

export const JURISDICTIONS = ["US", "UK"] as const
const MAX = 1000

export interface RightsDraft {
  /** "" means no rights record. */
  licence: LicenceId | ""
  sourceUrl: string
  attribution: string
  jurisdictionsChecked: string[]
  dateVerified: string
}

export function today(): string {
  const d = new Date()
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-")
}

export function draftFrom(rights: RightsRecord | undefined): RightsDraft {
  if (!rights) return { licence: "", sourceUrl: "", attribution: "", jurisdictionsChecked: [...JURISDICTIONS], dateVerified: today() }
  const { title: _title, ...rest } = rights
  return { ...rest, jurisdictionsChecked: [...rights.jurisdictionsChecked] }
}

/** The record to export, titled with the scene's Source title, none when no licence is picked, or what's missing. */
export function finishRights(draft: RightsDraft, sourceTitle: string): { rights?: RightsRecord; problem?: string } {
  if (!draft.licence) return {}
  const title = oneLine(sourceTitle, MAX)
  const sourceUrl = draft.sourceUrl.trim()
  const attribution = draft.attribution.trim().slice(0, MAX)
  const missing = [
    !title && "a Source title (next to the scene's name)",
    !/^https?:\/\/\S+$/.test(sourceUrl) && "a source link (https://...)",
    LICENCES[draft.licence].attribution && !attribution && "the credit this licence asks for",
    draft.jurisdictionsChecked.length === 0 && "where it was checked",
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.dateVerified) && "the date it was checked",
  ].filter((m): m is string => Boolean(m))
  if (missing.length > 0) return { problem: `Rights need ${joinList(missing)}, or set Licence to None.` }
  return {
    rights: { title, sourceUrl, licence: draft.licence, attribution, jurisdictionsChecked: draft.jurisdictionsChecked, dateVerified: draft.dateVerified },
  }
}

function joinList(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
}
