/**
 * Checks the editor's scene before export and describes what would stop it,
 * in words the user can act on: "Line 14 (Captain: "Crikey! Oh...") ends at
 * 56.15 s, after the scene ends at 55.88 s", not `clips[13]`.
 *
 * Mirrors the rules `parseSceneManifest` (@dubbltake/shared) applies to
 * titles, roles and clips, so a scene with no problems here exports. The
 * manifest check still runs on export as the final word.
 */

import { msToSeconds, TEXT_LIMITS, type SceneClip, type SceneRole } from "@dubbltake/shared"

export interface ClipProblem {
  clipId: string
  /** Which part of the clip to flag in the table. */
  field: "time" | "role" | "line"
  /** What's wrong, without naming the clip, e.g. "ends after the scene ends at 55.88 s". */
  text: string
}

export interface ExportProblems {
  /** Problems with the scene as a whole (title, roles). Full sentences. */
  scene: string[]
  /** One entry per problem, in clip order. A clip can have more than one. */
  clips: ClipProblem[]
}

export interface ExportCheckInput {
  title: string
  roles: readonly SceneRole[]
  clips: readonly SceneClip[]
  /** The scene length export writes to the manifest. */
  durationMs: number
}

export function findExportProblems({ title, roles, clips, durationMs }: ExportCheckInput): ExportProblems {
  const scene: string[] = []
  if (!title.trim()) scene.push("The scene needs a title.")
  else if (title.trim().length > TEXT_LIMITS.sceneTitle) {
    scene.push(`The title is longer than ${TEXT_LIMITS.sceneTitle} characters.`)
  }
  roles.forEach((role, i) => {
    if (!role.name.trim()) scene.push(`Role ${i + 1} needs a name.`)
    else if (role.name.length > TEXT_LIMITS.roleName) {
      scene.push(`Role ${i + 1} (${role.name.slice(0, 20)}...) has a name longer than ${TEXT_LIMITS.roleName} characters.`)
    }
  })

  const roleIds = new Set(roles.map((r) => r.id))
  const problems: ClipProblem[] = []
  for (const clip of clips) {
    const add = (field: ClipProblem["field"], text: string) => problems.push({ clipId: clip.id, field, text })
    if (clip.endMs > durationMs) {
      add("time", `ends at ${formatSeconds(clip.endMs)}, after the scene ends at ${formatSeconds(durationMs)}`)
    }
    if (clip.startMs < 0) add("time", "starts before the scene does")
    if (clip.endMs <= clip.startMs) {
      add("time", `ends at ${formatSeconds(clip.endMs)}, which is not after its start at ${formatSeconds(clip.startMs)}`)
    }
    if (!roleIds.has(clip.roleId)) add("role", "has no role")
    if (clip.line.length > TEXT_LIMITS.line) {
      add("line", `has a line longer than ${TEXT_LIMITS.line} characters`)
    }
  }
  return { scene, clips: problems }
}

export function hasExportProblems(problems: ExportProblems): boolean {
  return problems.scene.length > 0 || problems.clips.length > 0
}

/** Every problem as a full sentence, scene problems first. */
export function describeExportProblems(
  problems: ExportProblems,
  clips: readonly SceneClip[],
  roles: readonly SceneRole[],
): string[] {
  const indexById = new Map(clips.map((c, i) => [c.id, i]))
  return [
    ...problems.scene,
    ...problems.clips.map((p) => {
      const i = indexById.get(p.clipId)!
      return `${clipLabel(clips[i], i, roles)} ${p.text}.`
    }),
  ]
}

/** How the user knows a clip: its number in the table, role and the start of its line. */
export function clipLabel(clip: SceneClip, index: number, roles: readonly SceneRole[]): string {
  const role = roles.find((r) => r.id === clip.roleId)?.name.trim()
  const line = clip.line.trim()
  const quote = line ? `"${line.length > LINE_PREVIEW ? `${line.slice(0, LINE_PREVIEW).trimEnd()}...` : line}"` : ""
  const detail = [role, quote].filter(Boolean).join(": ")
  return `Line ${index + 1}${detail ? ` (${detail})` : ""}`
}

const LINE_PREVIEW = 20

function formatSeconds(ms: number): string {
  return `${msToSeconds(ms).toFixed(2)} s`
}
