/**
 * The mic setup wizard's model: which screen it's on, what each step found, and
 * the plain words that explain a result. Kept free of React and Web Audio so it
 * can be tested, and so the styleguide can show every screen from a made-up
 * state.
 *
 * The screens, in order:
 *   start   What you'll hear the game through: speakers or headphones.
 *   mic     Listens for a moment: is the mic sending sound? (Automatic.)
 *   volume  The player counts "one, two, three", which sets their volume.
 *   sync    On speakers, five clicks timed on the way back; on headphones,
 *           the player claps along to a beat.
 *   done    A summary, and a chance to hear yourself.
 */

export type Output = "speakers" | "headphones"
export type WizardStep = "start" | "mic" | "volume" | "sync" | "done"
/** Where a step is: waiting for the player, running, showing its result, or stuck. */
export type StepPhase = "ready" | "busy" | "result" | "failed"

export interface VolumeResult {
  /** The voice level saved (voice-level.ts), 1 for no change. */
  level: number
  /** The mic was too quiet to bring all the way up. */
  tooQuiet: boolean
  /** The mic itself distorted. */
  clipping: boolean
}

export type SyncResult =
  /** Measured and saved: positive moves takes earlier (sync-offset.ts). */
  | { kind: "measured"; ms: number }
  /** Not measured: the player skipped it. The saved timing is kept. */
  | { kind: "skipped" }
  /** Measuring failed, so the typical timing (DEFAULT_SYNC_OFFSET_MS) is used instead. */
  | { kind: "typical"; ms: number }

export interface WizardState {
  step: WizardStep
  phase: StepPhase
  output: Output | null
  /** The mic's name, as the browser gives it, once it's open. */
  device: string | null
  volume: VolumeResult | null
  sync: SyncResult | null
  /** Why the current step failed, in a sentence or two. */
  error: string | null
}

export const WIZARD_START: WizardState = {
  step: "start",
  phase: "ready",
  output: null,
  device: null,
  volume: null,
  sync: null,
  error: null,
}

/** The three steps the progress bar shows (start and done aren't steps). */
export const PROGRESS_STEPS = ["mic", "volume", "sync"] as const
export type ProgressStep = (typeof PROGRESS_STEPS)[number]

export const PROGRESS_LABEL: Record<ProgressStep, string> = {
  mic: "Mic",
  volume: "Volume",
  sync: "Sync",
}

/** How a progress step shows: still to come, the one on screen, done, or skipped. */
export type ProgressState = "todo" | "now" | "done" | "skipped"

export function progressState(state: WizardState, step: ProgressStep): ProgressState {
  if (step === "sync" && state.sync?.kind === "skipped") return "skipped"
  const order: WizardStep[] = ["start", "mic", "volume", "sync", "done"]
  const at = order.indexOf(state.step)
  const mine = order.indexOf(step)
  if (at > mine) return "done"
  if (at === mine) return state.phase === "result" ? "done" : "now"
  return "todo"
}

/** The screen after `step`. */
export function nextStep(step: WizardStep): WizardStep {
  switch (step) {
    case "start":
      return "mic"
    case "mic":
      return "volume"
    case "volume":
      return "sync"
    case "sync":
    case "done":
      return "done"
  }
}

/** Moves on to the next screen, ready for the player. */
export function advance(state: WizardState): WizardState {
  const step = nextStep(state.step)
  return { ...state, step, phase: "ready", error: null }
}

/** Levels this close to 1 (100%) count as no change. */
const LEVEL_SAME = 0.1
/** Offsets this small count as already in sync. */
const SYNC_SAME_MS = 15

/** The volume result in a sentence, for the player. */
export function describeVolume(result: VolumeResult): {
  headline: string
  detail: string
} {
  const percent = `${Math.round(result.level * 100)}%`
  const headline =
    Math.abs(result.level - 1) < LEVEL_SAME
      ? "Your volume is spot on."
      : result.level > 1
        ? `Your mic is on the quiet side, so we'll turn you up to ${percent}.`
        : `Your mic is on the loud side, so we'll turn you down to ${percent}.`
  const detail = result.clipping
    ? "Your mic is distorting. Turn its input down in your computer's sound settings, then try again."
    : result.tooQuiet
      ? "Your mic is very quiet, even turned all the way up. Turn its input up in your computer's sound settings, or move closer."
      : "Now you'll sound as loud as everyone else."
  return { headline, detail }
}

/** Whether the volume result needs the player's attention. */
export function volumeNeedsAttention(result: VolumeResult): boolean {
  return result.clipping || result.tooQuiet
}

/** The sync result in a sentence, for the player. */
export function describeSync(result: SyncResult): {
  headline: string
  detail: string
} {
  if (result.kind === "skipped") {
    return { headline: "Skipped for now.", detail: "Your timing stays as it was. Run setup again from the settings cog any time." }
  }
  if (result.kind === "typical") {
    return {
      headline: "We'll use a typical timing.",
      detail: `Your lines will move ${result.ms} ms earlier, which suits most setups. Fine-tune it any time in the settings cog.`,
    }
  }
  // Sound never lands early, so a result at or below zero means on time (sync-offset.ts clamps it so too).
  const ms = Math.round(result.ms)
  if (ms < SYNC_SAME_MS) return { headline: "You're right on time.", detail: "No change needed." }
  return {
    headline: `We'll move your lines ${ms} ms earlier.`,
    detail: "That way they land right on cue with the video.",
  }
}

/** One line per step for the summary: what it's called, what it found, and whether it was skipped. */
export function summaryRows(state: WizardState): { label: string; value: string; skipped: boolean }[] {
  const rows = [{ label: "Mic", value: state.device ?? "Working", skipped: false }]
  if (state.volume) rows.push({ label: "Volume", value: `${Math.round(state.volume.level * 100)}%`, skipped: false })
  if (state.sync?.kind === "skipped") rows.push({ label: "Sync", value: "Skipped", skipped: true })
  else if (state.sync?.kind === "typical") rows.push({ label: "Sync", value: `Typical (${state.sync.ms} ms earlier)`, skipped: false })
  else if (state.sync) {
    const ms = Math.round(state.sync.ms)
    rows.push({ label: "Sync", value: ms < SYNC_SAME_MS ? "On time" : `${ms} ms earlier`, skipped: false })
  }
  return rows
}

/** The headphones sync step's cue for the player, given how many beats have played (CLAP_BEATS). */
export function clapCue(beats: number, countIn: number): { text: string; clapping: boolean } {
  if (beats === 0) return { text: "Get ready\u2026", clapping: false }
  if (beats <= countIn) return { text: `Listen\u2026 ${beats}`, clapping: false }
  return { text: "Clap!", clapping: true }
}

/** When each word of "one, two, three" lights up, in ms from the start of the volume capture. */
export const COUNT_WORDS = [
  { word: "One", atMs: 300 },
  { word: "two", atMs: 1100 },
  { word: "three", atMs: 1900 },
] as const

/**
 * The mic's name, tidied for showing: browsers add things like "Default - "
 * and a USB id in brackets. Empty before permission is given.
 */
export function cleanDeviceLabel(label: string): string {
  const cleaned = label
    .replace(/^(default|communications)\s*-\s*/i, "")
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "")
    .trim()
  return cleaned && cleaned !== "unknown" ? cleaned : "Your mic"
}
