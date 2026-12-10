import { useState } from "react"
import { MicWizardView } from "../mic-setup/MicWizardView"
import { SetupMicTestView, type MicTestPhase, type MicTestRecording } from "../mic-setup/SetupMicTest"
import { TEST_VIEW, TEST_WORDS } from "../mic-setup/setup-mic-test"
import { WIZARD_START, type WizardState } from "../mic-setup/wizard-model"
import { Button } from "../ui"

const MIC = "MacBook Pro Microphone"
const ok = { level: 1.4, tooQuiet: false, clipping: false }

/** A made-up mic test recording: "one, two, three", each word `lateSec` after its beat. */
function fakeTake(lateSec: number): MicTestRecording {
  const rate = 8000
  const buffer = new AudioBuffer({ length: (TEST_VIEW.end - TEST_VIEW.start) * rate, sampleRate: rate })
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) {
    const t = TEST_VIEW.start + i / rate
    const word = TEST_WORDS.find((w) => t >= w.start + lateSec && t < w.end - 0.1 + lateSec)
    const shape = word ? Math.sin((Math.PI * (t - word.start - lateSec)) / (word.end - 0.1 - word.start)) : 0.02
    data[i] = shape * Math.sin(i * 0.9)
  }
  return { buffer, sceneStart: TEST_VIEW.start }
}

/** The mic test on the summary, in each of its states. */
const MIC_TESTS: { name: string; phase: MicTestPhase; take?: () => MicTestRecording }[] = [
  { name: "Ready", phase: { kind: "idle" } },
  { name: "Head", phase: { kind: "recording", sceneTime: 0.3 } },
  { name: "Saying two", phase: { kind: "recording", sceneTime: 1.9 } },
  { name: "On time", phase: { kind: "idle" }, take: () => fakeTake(0.02) },
  { name: "Late", phase: { kind: "idle" }, take: () => fakeTake(0.35) },
  { name: "Playing", phase: { kind: "playing", sceneTime: 2.9 }, take: () => fakeTake(0.02) },
  { name: "Failed", phase: { kind: "failed", message: "Mic access was blocked." } },
]

/** Every screen of the mic setup wizard, from made-up states (mic-setup/wizard-model.ts). */
const SCREENS: { name: string; state: WizardState; meter?: number; litWords?: number; beats?: number }[] = [
  { name: "Start", state: WIZARD_START },
  { name: "Mic: checking", state: { ...WIZARD_START, output: "speakers", step: "mic", phase: "busy", device: MIC }, meter: 0.18 },
  { name: "Mic: found", state: { ...WIZARD_START, output: "speakers", step: "mic", phase: "result", device: MIC }, meter: 0.15 },
  {
    name: "Mic: no sound",
    state: { ...WIZARD_START, output: "speakers", step: "mic", phase: "failed", device: MIC, error: "No sound is coming from your mic." },
  },
  { name: "Mic: blocked", state: { ...WIZARD_START, output: "speakers", step: "mic", phase: "failed", error: "Mic access was blocked." } },
  { name: "Volume: ready", state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "ready", device: MIC }, meter: 0.1 },
  { name: "Volume: counting", state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "busy", device: MIC }, meter: 0.55, litWords: 2 },
  { name: "Volume: set", state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "result", device: MIC, volume: ok } },
  {
    name: "Volume: too quiet",
    state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "result", device: MIC, volume: { level: 4, tooQuiet: true, clipping: false } },
  },
  {
    name: "Volume: too loud",
    state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "result", device: MIC, volume: { level: 0.5, tooQuiet: false, clipping: true } },
  },
  {
    name: "All set (too quiet)",
    state: {
      ...WIZARD_START,
      output: "speakers",
      step: "done",
      phase: "ready",
      device: MIC,
      volume: { level: 4, tooQuiet: true, clipping: false },
      sync: { kind: "measured", ms: 82 },
    },
  },
  { name: "Volume: not heard", state: { ...WIZARD_START, output: "speakers", step: "volume", phase: "failed", device: MIC } },
  { name: "Sync: ready", state: { ...WIZARD_START, output: "speakers", step: "sync", phase: "ready", device: MIC, volume: ok } },
  { name: "Sync: chiming", state: { ...WIZARD_START, output: "speakers", step: "sync", phase: "busy", device: MIC, volume: ok }, beats: 3 },
  {
    name: "Sync: done",
    state: { ...WIZARD_START, output: "speakers", step: "sync", phase: "result", device: MIC, volume: ok, sync: { kind: "measured", ms: 82 } },
  },
  { name: "Sync: not heard", state: { ...WIZARD_START, output: "speakers", step: "sync", phase: "failed", device: MIC, volume: ok } },
  { name: "Claps: ready", state: { ...WIZARD_START, output: "headphones", step: "sync", phase: "ready", device: MIC, volume: ok } },
  { name: "Claps: listening", state: { ...WIZARD_START, output: "headphones", step: "sync", phase: "busy", device: MIC, volume: ok }, beats: 2 },
  { name: "Claps: clapping", state: { ...WIZARD_START, output: "headphones", step: "sync", phase: "busy", device: MIC, volume: ok }, beats: 7 },
  { name: "Claps: not caught", state: { ...WIZARD_START, output: "headphones", step: "sync", phase: "failed", device: MIC, volume: ok } },
  {
    name: "All set (skipped sync)",
    state: { ...WIZARD_START, output: "speakers", step: "done", phase: "ready", device: MIC, volume: ok, sync: { kind: "skipped" } },
  },
  {
    name: "All set (speakers)",
    state: { ...WIZARD_START, output: "speakers", step: "done", phase: "ready", device: MIC, volume: ok, sync: { kind: "measured", ms: 82 } },
  },
  {
    name: "All set (headphones)",
    state: {
      ...WIZARD_START,
      output: "headphones",
      step: "done",
      phase: "ready",
      device: MIC,
      volume: { level: 1, tooQuiet: false, clipping: false },
      sync: { kind: "measured", ms: 186 },
    },
  },
]

export function MicWizardGallery() {
  const [at, setAt] = useState(0)
  const [micTestAt, setMicTestAt] = useState(0)
  const screen = SCREENS[at]
  const micTest = MIC_TESTS[micTestAt]
  const nothing = () => {}
  return (
    <div className="dt-sg-mw">
      <div className="dt-sg-row">
        {SCREENS.map((s, i) => (
          <Button key={s.name} size="sm" variant={i === at ? "mint" : "ghost"} onClick={() => setAt(i)}>
            {s.name}
          </Button>
        ))}
      </div>
      {screen.state.step === "done" && (
        <div className="dt-sg-row">
          {MIC_TESTS.map((p, i) => (
            <Button key={p.name} size="sm" variant={i === micTestAt ? "butter" : "ghost"} onClick={() => setMicTestAt(i)}>
              Mic test: {p.name}
            </Button>
          ))}
        </div>
      )}
      <div className="dt-sg-mw-stage">
        <div className="dt-sg-mw-card">
          <MicWizardView
            state={screen.state}
            kicker="Before your first game"
            leaveLabel="Later"
            titleId="sg-mic-wizard"
            meter={screen.meter ?? 0}
            litWords={screen.litWords ?? 0}
            beats={screen.beats ?? 0}
            hearYourself={
              screen.state.step === "done" ? (
                <SetupMicTestView phase={micTest.phase} take={micTest.take?.() ?? null} onRecord={nothing} onPlay={nothing} onStop={nothing} />
              ) : undefined
            }
            onChoose={nothing}
            onStart={nothing}
            onNext={nothing}
            onRetry={nothing}
            onSkip={nothing}
            onLeave={nothing}
            onDone={nothing}
            onRestart={nothing}
          />
        </div>
      </div>
    </div>
  )
}
