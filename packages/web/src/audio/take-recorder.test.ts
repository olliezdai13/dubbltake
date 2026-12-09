import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RECORDING_WINDOW } from "./recording-window"
import { TakeRecorder, type TakeMic, type TakePlayer } from "./take-recorder"
import type { RecordedChunk } from "./trim-recording"

/** A mic that records whether it was opened, capturing and released. */
class FakeMic implements TakeMic {
  inputLatency = 0
  deviceLabel = "Fake mic"
  capturing = false
  closed = false
  firstSamples?: () => Promise<void>
  start() {
    this.capturing = true
  }
  stop(): Promise<RecordedChunk[]> {
    this.capturing = false
    return Promise.resolve([])
  }
  close() {
    this.closed = true
  }
}

function fakeContext(): AudioContext {
  return {
    sampleRate: 1000,
    currentTime: 0,
    createBuffer: (_channels: number, length: number) => ({ duration: length / 1000, copyToChannel: () => {} }),
  } as unknown as AudioContext
}

/** A player whose playback ends straight away, or only when stopped. */
function fakePlayer(endsBy: "itself" | "stop"): TakePlayer & { stops: number } {
  let stopped: (() => void) | null = null
  const player = {
    outputLatency: 0,
    stops: 0,
    stop() {
      player.stops += 1
      stopped?.()
    },
    play() {
      const finished = new Promise<"ended" | "stopped">((resolve) => {
        if (endsBy === "itself") resolve("ended")
        else stopped = () => resolve("stopped")
      })
      return Promise.resolve({ startAt: 0, finished })
    },
  }
  return player as unknown as TakePlayer & { stops: number }
}

const scene = { noVoice: {} as AudioBuffer, voice: {} as AudioBuffer, durationSec: 30 }
/** Late enough in the scene that the lead-in needs no silence. */
const clip = { startMs: 10_000, endMs: 11_000 }

describe("TakeRecorder", () => {
  beforeEach(() => {
    // The "[dubbltake audio]" trail.
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    return () => vi.restoreAllMocks()
  })

  it("ends at once if cancelled while the mic is still opening, and closes the mic when it does open", async () => {
    let open!: (mic: FakeMic) => void
    const mic = new FakeMic()
    const recorder = new TakeRecorder(fakeContext(), fakePlayer("itself"), () => new Promise((resolve) => (open = resolve)))
    const recording = recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })
    await new Promise((resolve) => setTimeout(resolve, 0))
    recorder.cancel()
    expect(await recording).toBeNull()
    expect(recorder.recording).toBe(false)
    open(mic)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mic.closed).toBe(true)
  })

  it("ends the take and releases the mic when playback fails", async () => {
    const mic = new FakeMic()
    const player = fakePlayer("itself")
    player.play = () => Promise.reject(new Error("sound is paused"))
    const recorder = new TakeRecorder(fakeContext(), player, async () => mic)
    await expect(recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })).rejects.toThrow("sound is paused")
    expect(mic.closed).toBe(true)
    expect(mic.capturing).toBe(false)
    expect(recorder.recording).toBe(false)
  })

  it("starts capturing first, and schedules the silent part of the lead-in into the playback", async () => {
    const events: string[] = []
    const mic = new FakeMic()
    mic.start = () => {
      mic.capturing = true
      events.push("mic start")
    }
    const player = fakePlayer("itself")
    const play = player.play.bind(player)
    let delaySec: number | undefined
    player.play = ((range, layers, options) => {
      events.push("play")
      delaySec = options?.delaySec
      return play(range, layers, options)
    }) as TakePlayer["play"]
    const recorder = new TakeRecorder(fakeContext(), player, async () => mic)
    // A line 0.1 s into the scene with a 0.3 s lead-in: 0.2 s of it is silence.
    const window = { ...DEFAULT_RECORDING_WINDOW, leadInSec: 0.3, keepBeforeSec: 0.1 }
    expect(await recorder.record({ startMs: 100, endMs: 600 }, scene, { window })).not.toBeNull()
    expect(events).toEqual(["mic start", "play"])
    expect(delaySec).toBeCloseTo(0.2)
  })

  it("waits for the mic to deliver audio before playing", async () => {
    let deliver!: () => void
    const mic = new FakeMic()
    mic.firstSamples = () => new Promise<void>((resolve) => (deliver = resolve))
    const stages: string[] = []
    const recorder = new TakeRecorder(fakeContext(), fakePlayer("itself"), async () => mic)
    const recording = recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW, onStage: (s) => stages.push(s.kind) })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mic.capturing).toBe(true)
    expect(stages).toEqual([])
    deliver()
    expect(await recording).not.toBeNull()
    expect(stages).toEqual(["recording"])
  })

  it("opens a mic for each take and releases it when the take ends", async () => {
    const mics: FakeMic[] = []
    const recorder = new TakeRecorder(fakeContext(), fakePlayer("itself"), async () => {
      const mic = new FakeMic()
      mics.push(mic)
      return mic
    })

    expect(recorder.micOpen).toBe(false)
    const take = await recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })
    expect(take).not.toBeNull()
    await recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })

    expect(mics).toHaveLength(2)
    expect(mics.every((mic) => mic.closed && !mic.capturing)).toBe(true)
    expect(recorder.micOpen).toBe(false)
    expect(recorder.micInfo).toEqual({ deviceLabel: "Fake mic", inputLatency: 0 })
  })

  it("applies the voice level to the take", async () => {
    const peakAt = async (voiceLevel?: number) => {
      const mic = new FakeMic()
      // A steady tone at 0.1 across the whole capture.
      mic.stop = () => Promise.resolve([{ startFrame: 0, samples: new Float32Array(100_000).fill(0.1) }])
      const recorder = new TakeRecorder(fakeContext(), fakePlayer("itself"), async () => mic)
      return (await recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW, voiceLevel }))?.peakDb
    }
    expect(await peakAt()).toBeCloseTo(-20)
    expect(await peakAt(2)).toBeCloseTo(-13.98, 1)
  })

  it("releases the mic when a take is cancelled", async () => {
    const mic = new FakeMic()
    const recorder = new TakeRecorder(fakeContext(), fakePlayer("stop"), async () => mic)

    const recording = recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })
    // Let the take get as far as playing, then cancel it.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(recorder.micOpen).toBe(true)
    recorder.cancel()

    expect(await recording).toBeNull()
    expect(mic.closed).toBe(true)
    expect(mic.capturing).toBe(false)
    expect(recorder.micOpen).toBe(false)
  })

  it("keeps what was recorded when a take is finished early, marked as cut short", async () => {
    const mic = new FakeMic()
    mic.stop = () => Promise.resolve([{ startFrame: 0, samples: new Float32Array(100_000).fill(0.1) }])
    const ctx = fakeContext() as { currentTime: number } & AudioContext
    const recorder = new TakeRecorder(ctx, fakePlayer("stop"), async () => mic)

    const recording = recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })
    await new Promise((resolve) => setTimeout(resolve, 0))
    // Half a second into the 1 s line, after the 0.5 s lead-in.
    ctx.currentTime = 1
    recorder.finishEarly()

    const take = await recording
    expect(take?.complete).toBe(false)
    // The kept 0.5 s before the line, and the half of the line that was said.
    expect(take?.buffer.duration).toBeCloseTo(1)
    expect(mic.closed).toBe(true)
  })

  it("keeps no mic when opening it fails", async () => {
    const recorder = new TakeRecorder(fakeContext(), fakePlayer("itself"), () => Promise.reject(new Error("denied")))
    await expect(recorder.record(clip, scene, { window: DEFAULT_RECORDING_WINDOW })).rejects.toThrow("denied")
    expect(recorder.micOpen).toBe(false)
    expect(recorder.recording).toBe(false)
  })
})
