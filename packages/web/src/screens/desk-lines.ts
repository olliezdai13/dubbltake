/**
 * Pure helpers for the dubbing desk's line list: which lines have a take,
 * and what's left unrecorded before finishing.
 */

/** Where one of the player's lines is at, for the line pips. */
export type LineState = "empty" | "recorded" | "sent" | "failed"

export interface LineInfo {
  /** A take of it, here or on the host (from before a re-join). */
  hasTake: boolean
  /** The take's upload state, if there's one in flight or done. */
  upload: "encoding" | "sending" | "sent" | "failed" | null
}

export function lineState({ hasTake, upload }: LineInfo): LineState {
  if (upload === "failed") return "failed"
  if (upload === "sent") return "sent"
  return hasTake ? "recorded" : "empty"
}

/** How many lines would play silent if the player finished now. */
export function unrecordedCount(lines: readonly LineInfo[]): number {
  return lines.filter((l) => !l.hasTake).length
}

/** Whether any take is still on its way to the host. Finishing waits for them, as the round can end once everyone's done. */
export function anySending(lines: readonly LineInfo[]): boolean {
  return lines.some((l) => l.upload === "encoding" || l.upload === "sending")
}

/**
 * The order the desk walks a player's lines in: grouped by role, so they do
 * one character at a time. Roles come in the order they first speak in the
 * scene, and each role's lines stay in scene order. `lines` must be in scene
 * order (as `linesOf` gives them).
 */
export function linesByRole<T extends { roleId: string }>(lines: readonly T[]): T[] {
  const groups = new Map<string, T[]>()
  for (const line of lines) {
    const group = groups.get(line.roleId)
    if (group) group.push(line)
    else groups.set(line.roleId, [line])
  }
  return [...groups.values()].flat()
}

/**
 * Where the desk opens: the first line, in desk order, that has no take yet.
 * A player re-joining picks up where they left off; with every line done,
 * it's the first one.
 */
export function startIndex<T>(lines: readonly T[], hasTake: (line: T) => boolean): number {
  return Math.max(0, lines.findIndex((l) => !hasTake(l)))
}

/** "1 line has" / "3 lines have". */
export function linesHave(n: number): string {
  return n === 1 ? "1 line has" : `${n} lines have`
}
