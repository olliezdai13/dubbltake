import type { DubbableRole, VoteCandidate } from "@dubbltake/shared"

/** e.g. "Hildy (3 lines)". */
export function describeRole(role: DubbableRole): string {
  return `${role.name} (${role.clipIds.length} ${role.clipIds.length === 1 ? "line" : "lines"})`
}

/** e.g. "2:05" for 125 seconds. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

/** e.g. "Sam (Hildy, Walter)". */
export function describeCandidate(candidate: VoteCandidate): string {
  return `${candidate.title} (${candidate.credit})`
}
