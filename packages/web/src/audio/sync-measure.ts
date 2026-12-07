/**
 * The sync measurement (sync-offset.ts has the maths): plays chimes
 * through the speakers on an open mic and works out how late they land,
 * finding them by their shape (matched-filter.ts), or, on headphones,
 * plays a beat the player claps along to and times the claps.
 * Used by the mic setup wizard (mic-setup/). The mic must be open raw (MicRecorder.open), not capturing
 * yet; this starts and stops its capture.
 */

import { audioLog, describeContext } from "./audio-log"
import { clickOffsets, type EchoWindow } from "./click-echo"
import { matchOffsets } from "./matched-filter"
import { chimeTemplates, writeBeats, writeChimes } from "./sync-sounds"
import type { MicRecorder } from "./mic-recorder"
import { CALIBRATION_CLICKS, CALIBRATION_WINDOW, calibrationOffsetMs, CLAP_BEATS, CLAP_COUNT_IN, CLAP_MEASURED, CLAP_WINDOW, clapOffsetMs } from "./sync-offset"
import { settleWithin } from "./timeout"
import { trimRecording } from "./trim-recording"

/** Scheduling slack before the first click. */
const FIRST_CLICK_SEC = 0.15
/** Longest the mic gets to start delivering audio. */
const MIC_WARMUP_MS = 500
/** Capture past where the last click's echo is looked for. */
const SLACK_SEC = 0.05

/**
 * This device's offset in ms, or null if the clicks weren't clearly heard.
 * Throws if the mic heard nothing at all. `cancelled` is checked between
 * steps, so a closed wizard stops it. `onClicks` is told how many ms from
 * now the first click plays, so a screen can light up in time with them.
 */
export async function measureSyncOffset(
  ctx: AudioContext,
  mic: MicRecorder,
  cancelled: () => boolean = () => false,
  onClicks?: (startInMs: number) => void,
): Promise<number | null> {
  const write = (track: Float32Array, rate: number) => writeChimes(track, rate, CALIBRATION_CLICKS)
  // The chimes are known exactly, so they're found by their shape (matched-filter.ts), not their loudness.
  const find: Find = (recording, rate, start, expected, search) =>
    matchOffsets(recording, rate, start, expected, chimeTemplates(rate, expected.length), search)
  const late = await playAndListen(ctx, mic, write, find, CALIBRATION_CLICKS, CALIBRATION_CLICKS, CALIBRATION_WINDOW, cancelled, onClicks)
  if (!late) return null
  const ms = calibrationOffsetMs(late)
  audioLog(`sync: clicks late by ${describeLate(late)} ms; offset ${ms ?? "none"}`, describeContext(ctx))
  return ms
}

/**
 * The same offset on headphones, where the mic can't hear the clicks: a
 * steady beat plays, the player listens to the count-in and then claps
 * along, and the claps are timed against the beats. A clap lands as late
 * as the beat took to reach their ears, plus the mic's delay, which is what
 * a take needs taken off. Null if the claps weren't steady enough.
 */
export async function measureClapOffset(
  ctx: AudioContext,
  mic: MicRecorder,
  cancelled: () => boolean = () => false,
  onBeats?: (startInMs: number) => void,
): Promise<number | null> {
  const write = (track: Float32Array, rate: number) => writeBeats(track, rate, CLAP_BEATS, CLAP_COUNT_IN)
  // A clap's sound isn't known ahead, so claps are found by where they start (click-echo.ts).
  const late = await playAndListen(ctx, mic, write, clickOffsets, CLAP_BEATS, CLAP_MEASURED, CLAP_WINDOW, cancelled, onBeats)
  if (!late) return null
  const ms = clapOffsetMs(late)
  audioLog(`sync: claps late by ${describeLate(late)} ms; offset ${ms ?? "none"}`, describeContext(ctx))
  return ms
}

function describeLate(late: readonly (number | null)[]): string {
  return late.map((s) => (s === null ? "?" : Math.round(s * 1000))).join(", ")
}

/** Finds how late each expected sound landed in a recording (click-echo.ts and matched-filter.ts both fit). */
type Find = (recording: Float32Array, rate: number, recordingStart: number, expected: readonly number[], search: EchoWindow) => (number | null)[]

/**
 * Plays a track (`write` fills it, sounds at `played`) on an open mic and
 * returns how late `find` heard something around each of the `measured`
 * times, or null if cancelled.
 */
async function playAndListen(
  ctx: AudioContext,
  mic: MicRecorder,
  write: (track: Float32Array, rate: number) => void,
  find: Find,
  played: readonly number[],
  measured: readonly number[],
  search: EchoWindow,
  cancelled: () => boolean,
  onStart?: (startInMs: number) => void,
): Promise<(number | null)[] | null> {
  mic.start()
  await settleWithin(mic.firstSamples(), MIC_WARMUP_MS, () => undefined)
  if (cancelled()) return null

  const rate = ctx.sampleRate
  const last = played[played.length - 1]
  const buffer = ctx.createBuffer(1, Math.ceil((last + 0.1) * rate), rate)
  const track = new Float32Array(buffer.length)
  write(track, rate)
  buffer.copyToChannel(track, 0)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  const startAt = ctx.currentTime + FIRST_CLICK_SEC
  source.start(startAt)
  onStart?.(Math.max(0, (startAt - ctx.currentTime) * 1000))

  // The same latency a take takes off: where the sounds should land in the capture.
  const latency = (ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0) + mic.inputLatency
  const endAt = startAt + measured[measured.length - 1] + latency + search.afterSec + SLACK_SEC
  const stopEarly = () => {
    try {
      source.stop()
    } catch {
      // Not started, or already stopped.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, (endAt - ctx.currentTime) * 1000))
  const chunks = await mic.stop()
  if (cancelled()) {
    stopEarly()
    return null
  }

  if (chunks.length === 0) throw new Error("The mic heard nothing.")
  const first = chunks[0]
  const end = chunks[chunks.length - 1]
  const samples = trimRecording(chunks, first.startFrame, end.startFrame + end.samples.length - first.startFrame)
  const expected = measured.map((at) => startAt + at + latency)
  return find(samples, rate, first.startFrame / rate, expected, search)
}
