/**
 * Makes a whole scene from just a video, all in the browser:
 *
 * 1. The video is cut to the part kept (the trim) and converted to the
 *    scene format (convert-media.ts). Everything after works on that part
 *    alone, so a tight trim is quicker.
 * 2. Its sound is split into the voices and everything else (HTDemucs,
 *    separate-voices.ts). "Everything else" is the mix minus the voices, so
 *    nothing but the voices changes.
 * 3. Both are encoded as the scene's Opus stems.
 * 4. The voices are transcribed with a time per word, cut into lines and
 *    grouped into speakers (speech.ts, script-lines.ts).
 *
 * The result is a draft for the editor to check: its media, a role per speaker
 * and a line per thing said. Models run in a worker; their files are downloaded
 * once from Hugging Face. The video never leaves the machine.
 */

import { NEW_SCENE_MAX_DURATION_MS, NEW_SCENE_MIN_DURATION_MS, newSceneId, oneLine, SCENE_LIMITS, secondsToMs, sortClips, TEXT_LIMITS, type SceneClip, type SceneRole } from "@dubbltake/shared"
import { clampClip } from "../clip-bounds"
import { encodeStem, prepareVideo, type PreparedMedia } from "../convert-media"
import { detectSpeech } from "../detect-speech"
import { videoDuration, type PreparedSceneMedia } from "../load-scene"
import { tooShortMessage, trimProblem, type TrimRange } from "../trim-model"
import type { AutoStage, Backend, ScriptResultLine, WorkerRequest, WorkerResponse } from "./protocol"

export type AutoStep = "video" | AutoStage | "stems"

/** The steps in order, as the import screen lists them. */
export const AUTO_STEPS: readonly AutoStep[] = ["video", "separator-download", "separate", "stems", "speech-download", "transcribe", "speakers"]

export interface AutoSceneDraft {
  media: PreparedSceneMedia
  roles: SceneRole[]
  clips: SceneClip[]
  /** A line for the editor's status bar. */
  summary: string
}

export const SEPARATOR_RATE = 44_100
const STEM_RATE = 48_000
export const SPEECH_RATE = 16_000

/**
 * `speakers`: how many people speak in the video, if the user knows (better
 * roles); null to work it out. `trim`: the part of the video to make the
 * scene from; null for all of it.
 */
export async function makeAutoScene(
  file: File,
  speakers: number | null,
  onProgress: (step: AutoStep, done: number) => void,
  signal: AbortSignal,
  trim: TrimRange | null = null,
): Promise<AutoSceneDraft> {
  // 1. The video.
  const { video, durationSec, mix } = await readVideo(file, onProgress, signal, trim)

  // 2. The voices, and everything else.
  const { voices, rest } = await separateVoices(mix, onProgress, signal)

  // 3. The stems.
  onProgress("stems", 0)
  const voiceStem = await encodeStem(await resample(voices, SEPARATOR_RATE, STEM_RATE, 2), "voice")
  onProgress("stems", 0.5)
  const noVoiceStem = await encodeStem(await resample(rest, SEPARATOR_RATE, STEM_RATE, 2), "no-voice")
  onProgress("stems", 1)
  signal.throwIfAborted()

  // 4. The script.
  const voice16k = await speechVoice(voices)
  const speech = detectSpeech(voice16k, SPEECH_RATE)
  const script = await callWorker({ type: "script", id: 0, voice: voice16k.slice(), speech, speakers }, onProgress, signal)
  if (script.type !== "script") throw new Error("The speech model gave an unexpected result.")

  const durationMs = Math.round(durationSec * 1000)
  const { roles, clips } = draftLines(script.lines, script.speakers, durationMs)
  return {
    media: { original: video, voice: voiceStem, noVoice: noVoiceStem },
    roles,
    clips,
    summary:
      clips.length === 0
        ? "No speech found. Mark the lines yourself on the timeline."
        : `Found ${clips.length} ${clips.length === 1 ? "line" : "lines"} by ${roles.length} ${roles.length === 1 ? "speaker" : "speakers"}. Check each line's times, role and words, then export.`,
  }
}

/** Roles "Speaker 1", "Speaker 2"... and the lines as clips, inside the scene and the format's limits. */
export function draftLines(lines: readonly ScriptResultLine[], speakers: number, durationMs: number): { roles: SceneRole[]; clips: SceneClip[] } {
  const count = Math.min(speakers, SCENE_LIMITS.maxRoles)
  const roles: SceneRole[] = Array.from({ length: count }, (_, i) => ({ id: newSceneId("r"), name: `Speaker ${i + 1}` }))
  const clips = lines
    .slice(0, SCENE_LIMITS.maxClips)
    .map((line) =>
      clampClip(
        {
          id: newSceneId("c"),
          roleId: roles[Math.min(line.speaker, count - 1)]?.id ?? "",
          startMs: secondsToMs(line.start),
          endMs: secondsToMs(line.end),
          line: oneLine(line.text, TEXT_LIMITS.line),
        },
        durationMs,
      ),
    )
    .filter((c) => c.endMs > c.startMs && c.roleId)
  return { roles, clips: sortClips(clips) }
}

// --- The steps, also run one at a time by the debug view (debug/AutoDebug.tsx) ---

/** Step 1: the video (cut to `trim`) in the scene format, its length, and its sound as two 44.1 kHz channels. */
export async function readVideo(
  file: File,
  onProgress: (step: AutoStep, done: number) => void,
  signal: AbortSignal,
  trim: TrimRange | null = null,
): Promise<{ video: PreparedMedia; durationSec: number; mix: [Float32Array, Float32Array] }> {
  // The length is checked on the part asked for, as a cut video can run a few frames short of it.
  const problem = trim && trimProblem(trim, Number.POSITIVE_INFINITY)
  if (problem) throw new Error(problem)
  onProgress("video", 0)
  const video = await prepareVideo(file, (done) => onProgress("video", done), trim)
  signal.throwIfAborted()
  const durationSec = await measureVideo(video.bytes, video.type, file.name)
  if (!trim && durationSec * 1000 < NEW_SCENE_MIN_DURATION_MS) throw new Error(`${tooShortMessage()} This video is too short to use.`)
  if (durationSec * 1000 > NEW_SCENE_MAX_DURATION_MS) throw new Error(`Scenes can be up to ${NEW_SCENE_MAX_DURATION_MS / 60_000} minutes long. Trim the video to keep less of it.`)
  const mix = await decodeMix(video.bytes, durationSec)
  signal.throwIfAborted()
  return { video, durationSec, mix }
}

/** Step 2: the voices (HTDemucs, in the worker) and everything else (the mix minus the voices). */
export async function separateVoices(
  mix: readonly Float32Array[],
  onProgress: (step: AutoStep, done: number) => void,
  signal: AbortSignal,
): Promise<{ voices: Float32Array[]; rest: Float32Array[]; backend: Backend }> {
  const separated = await callWorker({ type: "separate", id: 0, left: mix[0].slice(), right: mix[1].slice() }, onProgress, signal)
  if (separated.type !== "separated") throw new Error("The voice separator gave an unexpected result.")
  const voices = [separated.left, separated.right]
  const rest = mix.map((channel, c) => channel.map((x, i) => x - voices[c][i]))
  return { voices, rest, backend: separated.backend }
}

/** The voices at 16 kHz mono, the rate the speech models work at. */
export async function speechVoice(voices: Float32Array[], rate = SEPARATOR_RATE): Promise<Float32Array> {
  return (await resample(voices, rate, SPEECH_RATE, 1)).getChannelData(0)
}

/**
 * The video's length as the browser plays it (what the editor checks the
 * stems against). A <video> element can wait indefinitely for its metadata,
 * e.g. in a background tab, so after a few seconds this reads the length
 * from the file itself instead.
 */
async function measureVideo(bytes: Uint8Array, type: string, fileName: string): Promise<number> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  try {
    return await withTimeout(videoDuration(url, fileName), VIDEO_METADATA_TIMEOUT_MS)
  } catch (e) {
    console.warn("Reading the video's length from the file instead", e)
    const mb = await import("mediabunny")
    const input = new mb.Input({ source: new mb.BufferSource(bytes), formats: mb.ALL_FORMATS })
    try {
      return await input.computeDuration()
    } finally {
      input.dispose()
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const VIDEO_METADATA_TIMEOUT_MS = 5000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer after ${ms} ms`)), ms)
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    )
  })
}

/** The video's sound as two 44.1 kHz channels, exactly as long as the video. */
async function decodeMix(bytes: Uint8Array, durationSec: number): Promise<[Float32Array, Float32Array]> {
  let audio: AudioBuffer
  try {
    audio = await new OfflineAudioContext(2, 1, SEPARATOR_RATE).decodeAudioData(bytes.slice().buffer)
  } catch {
    throw new Error("This video has no sound we can read, so there are no voices to find.")
  }
  const frames = Math.round(durationSec * SEPARATOR_RATE)
  const fit = (channel: Float32Array) => {
    const out = new Float32Array(frames)
    out.set(channel.subarray(0, frames))
    return out
  }
  const left = fit(audio.getChannelData(0))
  const right = audio.numberOfChannels > 1 ? fit(audio.getChannelData(1)) : left.slice()
  return [left, right]
}

/** Channels at `from` Hz as an AudioBuffer at `to` Hz, with `channels` channels (1 mixes down). */
async function resample(data: Float32Array[], from: number, to: number, channels: number): Promise<AudioBuffer> {
  const length = Math.max(1, Math.round((data[0].length * to) / from))
  const ctx = new OfflineAudioContext(channels, length, to)
  const buffer = ctx.createBuffer(data.length, data[0].length, from)
  data.forEach((channel, c) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c))
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  source.start()
  return ctx.startRendering()
}

// --- The worker ---

let worker: Worker | null = null
let nextId = 1

/** One worker for the page, so models stay loaded between scenes. Cancelling ends it. */
function getWorker(): Worker {
  worker ??= new Worker(new URL("./auto-scene.worker.ts", import.meta.url), { type: "module" })
  return worker
}

/** Sends one request to the worker; resolves with its reply. Progress arrives on the way. Aborting ends the worker. */
export function callWorker(request: WorkerRequest, onProgress: (step: AutoStep, done: number) => void, signal: AbortSignal): Promise<WorkerResponse> {
  signal.throwIfAborted()
  const id = nextId++
  const w = getWorker()
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener("message", onMessage)
      w.removeEventListener("error", onError)
      signal.removeEventListener("abort", onAbort)
    }
    const onMessage = (e: MessageEvent<WorkerResponse>) => {
      const reply = e.data
      if (reply.id !== id) return
      if (reply.type === "progress") return onProgress(reply.stage, reply.done)
      cleanup()
      if (reply.type === "error") reject(new Error(reply.message))
      else resolve(reply)
    }
    const onError = (e: ErrorEvent) => {
      cleanup()
      worker?.terminate()
      worker = null
      reject(new Error(e.message || "The voice models stopped working. The browser may have run out of memory."))
    }
    const onAbort = () => {
      cleanup()
      worker?.terminate()
      worker = null
      reject(signal.reason)
    }
    w.addEventListener("message", onMessage)
    w.addEventListener("error", onError)
    signal.addEventListener("abort", onAbort)
    const transfer = request.type === "separate" ? [request.left.buffer, request.right.buffer] : []
    w.postMessage({ ...request, id }, transfer)
  })
}
