/**
 * Pure state and formatting helpers for the scene editor launcher
 * (ImportPanel.tsx and ProcessingCard.tsx). Kept free of DOM/React so the
 * file routing, stage mapping and formatting stay unit-tested.
 */

import { DUBBL_EXTENSION } from "@dubbltake/shared"
import type { IconName } from "../ui"
import type { AutoStep } from "./auto/auto-scene"

/** Choices for "Number of speaking roles?": null is Auto (detect automatically). */
export const SPEAKER_CHOICES: readonly (number | null)[] = [null, 1, 2, 3, 4, 5, 6, 7, 8]

/** File input accept string: any common video, or an existing .dubbl scene. */
export const LAUNCHER_ACCEPT = `video/*,.mkv,.mov,${DUBBL_EXTENSION}`

/** Format badges shown in the drop zone. */
export const VIDEO_FORMAT_LABELS = ["MP4", "MOV", "MKV", "WebM"] as const

const VIDEO_EXTENSIONS = /\.(mp4|mov|mkv|webm|m4v|avi|ogv)$/i

export type LauncherFileKind = "dubbl" | "video" | "unsupported"

/** Routes a dropped or picked file to either the .dubbl opener or the video pipeline. */
export function classifyLauncherFile(file: { name: string; type: string }): LauncherFileKind {
  const name = file.name.trim()
  if (name.toLowerCase().endsWith(DUBBL_EXTENSION)) return "dubbl"
  if (file.type.toLowerCase().startsWith("video/") || VIDEO_EXTENSIONS.test(name)) return "video"
  return "unsupported"
}

/** "the-big-sleep_final.mp4" -> "the big sleep final". */
export function prettySceneName(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim()
}

// --- Processing pipeline presentation ---

export type PipelineStageId = "video" | "voices" | "script" | "speakers"

export interface PipelineStage {
  id: PipelineStageId
  label: string
  icon: IconName
}

/** Four plain-English stages covering the seven internal AutoSteps. */
export const PIPELINE_STAGES: readonly PipelineStage[] = [
  { id: "video", label: "Load video", icon: "film" },
  { id: "voices", label: "Remove voices", icon: "wave" },
  { id: "script", label: "Write script", icon: "chat" },
  { id: "speakers", label: "Speaker identification", icon: "players" },
]

export interface StepPresentation {
  stage: PipelineStageId
  /** Clear headline for the active step, paired with its single percentage bar. */
  label: string
  /** Optional one-time cache note shown only while downloading model files. */
  downloadNote?: string
}

export const STEP_PRESENTATION: Record<AutoStep, StepPresentation> = {
  video: {
    stage: "video",
    label: "Reading your video",
  },
  "separator-download": {
    stage: "voices",
    label: "Downloading voice remover model",
    downloadNote: "170 MB one-time download, cached in this browser for next time.",
  },
  separate: {
    stage: "voices",
    label: "Removing original voices",
  },
  stems: {
    stage: "voices",
    label: "Removing original voices",
  },
  "speech-download": {
    stage: "script",
    label: "Downloading speech models",
    downloadNote: "Up to 240 MB one-time download, cached in this browser for next time.",
  },
  transcribe: {
    stage: "script",
    label: "Writing the script",
  },
  speakers: {
    stage: "speakers",
    label: "Identifying speakers",
  },
}

/**
 * Progress (0..1) shown for the active step. Stem encoding is nested into the
 * tail of "Removing original voices" (90%..100%) so the bar moves smoothly
 * without resetting or surfacing an internal technical step.
 */
const SEPARATE_SHARE = 0.9

export function stepProgress(step: AutoStep, done: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(done) ? done : 0))
  if (step === "separate") return clamped * SEPARATE_SHARE
  if (step === "stems") return SEPARATE_SHARE + clamped * (1 - SEPARATE_SHARE)
  return clamped
}

/** Index of the active stage (0..3) for a given AutoStep. */
export function stageIndexOf(step: AutoStep): number {
  const stageId = STEP_PRESENTATION[step].stage
  return PIPELINE_STAGES.findIndex((s) => s.id === stageId)
}

/** Compact file size for the launcher headers ("18.4 MB", "820 KB"). */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B"
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Elapsed wall time or video duration ("0:05", "1:42"). */
export function formatElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return `${mins}:${secs.toString().padStart(2, "0")}`
}

/** Short label for the selected speaking role target. */
export function speakerSummary(speakers: number | null): string {
  if (speakers === null) return "Auto"
  return speakers === 1 ? "1 role" : `${speakers} roles`
}
