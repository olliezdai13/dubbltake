import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, type ReactNode } from "react"
import { LevelMeter } from "../room/LevelMeter"
import { CALIBRATION_CLICKS, CLAP_BEATS, CLAP_BEATS_TO_CLAP, CLAP_COUNT_IN } from "../audio/sync-offset"
import { Button, Icon, RecordingLight, type IconName } from "../ui"
import {
  clapCue,
  COUNT_WORDS,
  describeSync,
  describeVolume,
  progressState,
  PROGRESS_LABEL,
  PROGRESS_STEPS,
  summaryRows,
  volumeNeedsAttention,
  type Output,
  type WizardState,
} from "./wizard-model"
import "./mic-wizard.css"

export interface MicWizardViewProps {
  state: WizardState
  /** The small line over the title: "Before your first game", or "Settings". */
  kicker: string
  /** The leave button's label on every screen but the last: "Later" or "Cancel". */
  leaveLabel: string
  titleId: string
  /** The mic's level, 0..1, while it's open. */
  meter: number
  /** Volume step: how many of "one, two, three" have lit up. */
  litWords: number
  /** Sync step: how many chimes (speakers) or beats (headphones) have played. */
  beats: number
  /** On the summary: the record-and-play-back test (MicTest). */
  hearYourself?: ReactNode
  onChoose: (output: Output) => void
  onStart: () => void
  onNext: () => void
  onRetry: () => void
  onSkip: () => void
  onLeave: () => void
  onDone: () => void
  /** On the summary: back to the first screen, to run setup again from scratch. */
  onRestart: () => void
}

/**
 * Every screen of the mic setup wizard (MicWizard.tsx has the audio), drawn
 * from its state alone, so the styleguide can show each one. A dark card,
 * unlike anything else on the landing page, with one job per screen and one
 * main button.
 */
export function MicWizardView(props: MicWizardViewProps) {
  const { state, kicker, titleId } = props
  const reduceMotion = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  const screenKey = `${state.step}-${state.phase === "failed" ? "failed" : state.phase === "result" ? "result" : "main"}`

  // A new screen's title is read out, and keyboard focus starts from it.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    heading.current?.focus({ preventScroll: true })
  }, [screenKey])

  const screen = screenFor(props)
  return (
    <div className="mw-card" data-step={state.step}>
      <div className="mw-badge" aria-hidden>
        <Icon name="mic" size={34} />
      </div>
      <p className="mw-kicker">{kicker}</p>
      <h2 className="dt-display mw-title" id={titleId} ref={heading} tabIndex={-1}>
        {screen.title}
      </h2>
      {state.step !== "start" && <Progress state={state} />}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={screenKey}
          className="mw-body"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -24 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          {screen.body}
        </motion.div>
      </AnimatePresence>
      <p className="mw-sr" aria-live="polite">
        {screen.status}
      </p>
      {/* Kept while a step runs, empty, so the card doesn't jump. */}
      <div className="mw-actions">{screen.actions}</div>
    </div>
  )
}

interface Screen {
  title: string
  body: ReactNode
  actions?: ReactNode
  /** What a screen reader hears when this screen comes up or changes. */
  status: string
}

function screenFor(p: MicWizardViewProps): Screen {
  const { state } = p
  const leave = (
    <Button variant="ghost" onClick={p.onLeave}>
      {p.leaveLabel}
    </Button>
  )

  switch (state.step) {
    case "start":
      return {
        title: "Set up your mic",
        status: "",
        body: (
          <>
            <p className="mw-lede">It takes about 20 seconds. You'll sound as loud as everyone else, and your lines will land right on cue.</p>
            <ol className="mw-preview">
              <PreviewItem icon="mic" n={1} text="We check we can hear you" />
              <PreviewItem icon="wave" n={2} text="You count to three" />
              <PreviewItem icon="volume" n={3} text="We sync your timing" />
            </ol>
            <p className="mw-question">What will you hear the game through?</p>
            <div className="mw-choices">
              <button type="button" className="mw-choice" onClick={() => p.onChoose("speakers")}>
                <Icon name="speaker" size={40} />
                <span className="mw-choice-name">Speakers</span>
                <span className="mw-choice-note">Laptop or desk speakers</span>
              </button>
              <button type="button" className="mw-choice" onClick={() => p.onChoose("headphones")}>
                <Icon name="headphones" size={40} />
                <span className="mw-choice-name">Headphones</span>
                <span className="mw-choice-note">Or earbuds</span>
              </button>
            </div>
          </>
        ),
        actions: leave,
      }

    case "mic":
      if (state.phase === "failed") {
        const blocked = state.error?.includes("blocked")
        return {
          title: "We can't hear your mic",
          status: `We can't hear your mic. ${state.error ?? ""}`,
          body: (
            <Problem
              message={state.error ?? "No sound is coming from your mic."}
              tips={
                blocked
                  ? ["Click the mic or lock icon in your browser's address bar.", "Allow the microphone for this site, then try again."]
                  : [
                      "Check your mic isn't muted, and is plugged in.",
                      "Pick the right mic in your computer's sound settings.",
                      "Still nothing? Close other apps that might be using it.",
                    ]
              }
            />
          ),
          actions: (
            <>
              {leave}
              <Button variant="mint" size="lg" icon="return" onClick={p.onRetry}>
                Try again
              </Button>
            </>
          ),
        }
      }
      return {
        title: state.phase === "result" ? "Found your mic" : "Checking your mic",
        status: state.phase === "result" ? `Found your mic: ${state.device ?? ""}` : "Checking your mic. Stay quiet for a moment.",
        body: (
          <>
            <DeviceChip device={state.device} found={state.phase === "result"} />
            <Listening meter={p.meter} live={state.phase === "busy"} />
            <p className="mw-instruction">
              {state.phase === "result" ? "Sounds good." : state.device ? "Stay quiet for a moment\u2026" : "If your browser asks to use your mic, tap Allow."}
            </p>
          </>
        ),
      }

    case "volume": {
      if (state.phase === "failed") {
        return {
          title: "We didn't hear you",
          status: "We didn't hear you count. Get closer to your mic, speak up a little, and try again.",
          body: (
            <Problem message="We didn't hear you count." tips={["Get a little closer to your mic.", "Speak up, as if you're across a table from a friend."]} />
          ),
          actions: (
            <>
              {leave}
              <Button variant="mint" size="lg" icon="return" onClick={p.onRetry}>
                Try again
              </Button>
            </>
          ),
        }
      }
      if (state.phase === "result" && state.volume) {
        const words = describeVolume(state.volume)
        return {
          title: volumeNeedsAttention(state.volume) ? "Check your mic" : "Volume set",
          status: `${words.headline} ${words.detail}`.trim(),
          body: <Result headline={words.headline} detail={words.detail} warn={volumeNeedsAttention(state.volume)} />,
          actions: (
            <>
              <Button variant="ghost" icon="return" onClick={p.onRetry}>
                Redo
              </Button>
              <Button variant="mint" size="lg" icon="next" onClick={p.onNext}>
                Next
              </Button>
            </>
          ),
        }
      }
      const busy = state.phase === "busy"
      return {
        title: "Set your volume",
        status: busy ? "Listening. Count one, two, three." : "Press Start, then count out loud: one, two, three.",
        body: (
          <>
            <p className="mw-instruction">{busy ? "Count out loud now:" : "Press Start, then count out loud, like you're chatting with a friend:"}</p>
            <p className="dt-display mw-count" aria-hidden>
              {COUNT_WORDS.map((w, i) => (
                <span key={w.word} className={`mw-count-word${busy && i < p.litWords ? " is-lit" : ""}`}>
                  {w.word}
                  {i < COUNT_WORDS.length - 1 ? "," : ""}
                </span>
              ))}
            </p>
            <Listening meter={p.meter} live={busy} />
          </>
        ),
        actions: busy ? undefined : (
          <>
            {leave}
            <Button variant="mint" size="lg" icon="record" onClick={p.onStart}>
              Start
            </Button>
          </>
        ),
      }
    }

    case "sync":
      return state.output === "headphones" ? clapScreen(p) : clickScreen(p)

    case "done":
      return {
        title: "You're all set!",
        status:
          "You're all set. " +
          summaryRows(state)
            .map((r) => `${r.label}: ${r.value}.`)
            .join(" "),
        body: (
          <>
            <dl className="mw-summary">
              {summaryRows(state).map((row) => (
                <div key={row.label} className="mw-summary-row">
                  <dt>
                    <span className={`mw-summary-mark is-${row.mark}`} aria-hidden>
                      {row.mark === "done" && <Icon name="check" size={12} />}
                      {row.mark === "warn" && "!"}
                    </span>
                    {row.label}
                  </dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
            {p.hearYourself && (
              <div className="mw-hear">
                <p className="mw-hear-title">Hear yourself</p>
                {/* What the test does, as a picture: you speak, then it plays back. */}
                <ol className="mw-hear-steps" aria-label="Record a line, then hear it played back">
                  <li>
                    <span className="mw-hear-step-icon is-record" aria-hidden>
                      <Icon name="mic" size={18} />
                    </span>
                    Say a line
                  </li>
                  <li className="mw-hear-arrow" aria-hidden>
                    <Icon name="next" size={16} />
                  </li>
                  <li>
                    <span className="mw-hear-step-icon is-play" aria-hidden>
                      <Icon name="volume" size={18} />
                    </span>
                    Hear it back
                  </li>
                </ol>
                {p.hearYourself}
              </div>
            )}
            <p className="mw-footnote">
              <Icon name="cog" size={16} /> Run this again any time from the settings cog.
            </p>
          </>
        ),
        actions: (
          <>
            <Button variant="ghost" icon="restart" onClick={p.onRestart}>
              Start over
            </Button>
            <Button variant="butter" size="lg" icon="check" onClick={p.onDone}>
              Done
            </Button>
          </>
        ),
      }
  }
}

/** What a sync step shows once it has a result: the same for clicks and claps. */
function syncResult(p: MicWizardViewProps): Screen | null {
  if (p.state.phase !== "result" || !p.state.sync) return null
  const words = describeSync(p.state.sync)
  return {
    title: "Timing synced",
    status: `${words.headline} ${words.detail}`.trim(),
    body: <Result headline={words.headline} detail={words.detail} />,
    actions: (
      <>
        <Button variant="ghost" icon="return" onClick={p.onRetry}>
          Redo
        </Button>
        <Button variant="mint" size="lg" icon="next" onClick={p.onNext}>
          Next
        </Button>
      </>
    ),
  }
}

function skipOrRetry(p: MicWizardViewProps) {
  return (
    <>
      <Button variant="ghost" onClick={p.onSkip}>
        Skip
      </Button>
      <Button variant="mint" size="lg" icon="return" onClick={p.onRetry}>
        Try again
      </Button>
    </>
  )
}

/** Sync on speakers: five chimes, heard back by the mic. */
function clickScreen(p: MicWizardViewProps): Screen {
  const { state } = p
  if (state.phase === "failed") {
    return {
      title: "We couldn't hear the chimes",
      status: "We couldn't hear the chimes. Turn your sound up, check it's coming out of your speakers, and try again, or skip this step.",
      body: (
        <Problem
          message="The chimes didn't come back clearly."
          tips={[
            "Turn your sound up.",
            "Check the sound is coming out of your speakers. On headphones? Go back and pick Headphones.",
            "Or skip this, and we'll use a typical timing that suits most setups.",
          ]}
        />
      ),
      actions: skipOrRetry(p),
    }
  }
  const result = syncResult(p)
  if (result) return result
  const busy = state.phase === "busy"
  return {
    title: "Sync your timing",
    status: busy ? "Playing chimes. Stay quiet." : "Press Play chimes. Turn your sound up and stay quiet while they play.",
    body: (
      <>
        <p className="mw-lede">
          Every computer adds a tiny delay between the video and your mic. We'll play 5 quick chimes and time how long they take to come back.
        </p>
        <div className="mw-clicks" aria-hidden>
          {CALIBRATION_CLICKS.map((_, i) => (
            <span key={i} className={`mw-click${busy && i < p.beats ? " is-on" : ""}`} />
          ))}
        </div>
        <p className="mw-tip">
          {busy ? (
            <>
              <RecordingLight on /> Shh&hellip; listening
            </>
          ) : (
            <>
              <Icon name="volume" size={18} /> Turn your sound up, and stay quiet while they play.
            </>
          )}
        </p>
      </>
    ),
    actions: busy ? undefined : (
      <>
        <Button variant="ghost" onClick={p.onSkip}>
          Skip
        </Button>
        <Button variant="mint" size="lg" icon="play" onClick={p.onStart}>
          Play chimes
        </Button>
      </>
    ),
  }
}

/** Sync on headphones: the player listens to a few beats, then claps along with the rest. */
function clapScreen(p: MicWizardViewProps): Screen {
  const { state } = p
  if (state.phase === "failed") {
    return {
      title: "We couldn't catch your claps",
      status: "We couldn't time your claps. Clap loudly near your mic, right on each high beat, and try again, or skip this step.",
      body: (
        <Problem
          message="Your claps weren't loud or steady enough to time."
          tips={[
            "Clap loudly, close to your mic.",
            `Listen to the first ${CLAP_COUNT_IN} low beats, then clap right on each high one.`,
            "Or skip this, and we'll use a typical timing that suits most setups.",
          ]}
        />
      ),
      actions: skipOrRetry(p),
    }
  }
  const result = syncResult(p)
  if (result) return result
  const busy = state.phase === "busy"
  const cue = clapCue(busy ? p.beats : 0, CLAP_COUNT_IN)
  return {
    title: "Clap to the beat",
    status: busy ? cue.text : `Press Start the beat. Listen to ${CLAP_COUNT_IN} beats, then clap along with the next ${CLAP_BEATS_TO_CLAP}.`,
    body: (
      <>
        <p className="mw-lede">
          Your headphones and mic add a tiny delay. You'll hear a steady beat: listen to the first {CLAP_COUNT_IN}, then clap along with the next{" "}
          {CLAP_BEATS_TO_CLAP}.
        </p>
        <div className="mw-beats" aria-hidden>
          <div className="mw-beat-group">
            <div className="mw-beat-dots">
              {CLAP_BEATS.slice(0, CLAP_COUNT_IN).map((_, i) => (
                <span key={i} className={`mw-beat is-listen${busy && i < p.beats ? " is-on" : ""}${busy && i === p.beats - 1 ? " is-now" : ""}`} />
              ))}
            </div>
            <span className="mw-beat-label">Listen</span>
          </div>
          <div className="mw-beat-group">
            <div className="mw-beat-dots">
              {CLAP_BEATS.slice(CLAP_COUNT_IN).map((_, n) => {
                const i = n + CLAP_COUNT_IN
                return <span key={i} className={`mw-beat${busy && i < p.beats ? " is-on" : ""}${busy && i === p.beats - 1 ? " is-now" : ""}`} />
              })}
            </div>
            <span className="mw-beat-label">Clap</span>
          </div>
        </div>
        {busy ? (
          <>
            <p key={cue.clapping ? p.beats : cue.text} className={`dt-display mw-cue${cue.clapping ? " is-clap" : ""}`}>
              {cue.text}
            </p>
            <p className="mw-tip">
              <RecordingLight on /> Listening for your claps
            </p>
          </>
        ) : (
          <p className="mw-tip">
            <Icon name="headphones" size={18} /> Keep your headphones on, and clap loudly near your mic.
          </p>
        )}
      </>
    ),
    actions: busy ? undefined : (
      <>
        <Button variant="ghost" onClick={p.onSkip}>
          Skip
        </Button>
        <Button variant="mint" size="lg" icon="play" onClick={p.onStart}>
          Start the beat
        </Button>
      </>
    ),
  }
}

function PreviewItem({ icon, n, text }: { icon: IconName; n: number; text: string }) {
  return (
    <li className="mw-preview-item">
      <span className="mw-preview-icon" aria-hidden>
        <Icon name={icon} size={22} />
      </span>
      <span className="mw-preview-n" aria-hidden>
        {n}
      </span>
      {text}
    </li>
  )
}

function Progress({ state }: { state: WizardState }) {
  return (
    <ol className="mw-progress" aria-label="Steps">
      {PROGRESS_STEPS.map((step) => {
        const how = progressState(state, step)
        return (
          <li key={step} className={`mw-progress-step is-${how}`} aria-current={how === "now" ? "step" : undefined}>
            <span className="mw-progress-dot" aria-hidden>
              {how === "done" && <Icon name="check" size={12} />}
            </span>
            {PROGRESS_LABEL[step]}
            {how === "skipped" && <span className="mw-progress-note"> (skipped)</span>}
          </li>
        )
      })}
    </ol>
  )
}

function DeviceChip({ device, found }: { device: string | null; found: boolean }) {
  return (
    <p className={`mw-device${found ? " is-found" : ""}`}>
      <Icon name={found ? "check" : "mic"} size={16} />
      <span>{device ?? "Opening your mic…"}</span>
    </p>
  )
}

/** The live level, with the recording light while the mic is capturing. */
function Listening({ meter, live }: { meter: number; live: boolean }) {
  return (
    <div className="mw-listening">
      {live ? (
        <RecordingLight on />
      ) : (
        <span className="mw-listening-mic" aria-hidden>
          <Icon name="mic" size={18} />
        </span>
      )}
      <LevelMeter value={meter} label="Mic level" />
    </div>
  )
}

function Result({ headline, detail, warn = false }: { headline: string; detail: string; warn?: boolean }) {
  return (
    <div className={`mw-result${warn ? " is-warn" : ""}`}>
      <span className="mw-result-icon" aria-hidden>
        {warn ? "!" : <Icon name="check" size={28} />}
      </span>
      <p className="mw-result-headline">{headline}</p>
      {detail && <p className="mw-result-detail">{detail}</p>}
    </div>
  )
}

function Problem({ message, tips }: { message: string; tips: string[] }) {
  return (
    <div className="mw-problem">
      <p className="mw-problem-message">{message}</p>
      <ul className="mw-problem-tips">
        {tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
    </div>
  )
}
