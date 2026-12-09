import { useState } from "react"
import { MicWizardView } from "../mic-setup/MicWizardView"
import { WIZARD_START, type WizardState } from "../mic-setup/wizard-model"
import { Button } from "../ui"

const MIC = "MacBook Pro Microphone"
const ok = { level: 1.4, tooQuiet: false, clipping: false }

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
  const screen = SCREENS[at]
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
                <div className="dt-cog-row">
                  <Button variant="ghost" size="sm" icon="record">
                    Record a line
                  </Button>
                </div>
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
