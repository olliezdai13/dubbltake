/**
 * Active video processing card for the scene editor launcher.
 * Shows the 4 plain-English stages (Load video -> Remove voices ->
 * Write script -> Match speakers) above a single clear progress bar
 * for whatever step is running right now.
 */

import { useEffect, useState } from "react"
import { Button, Icon } from "../ui"
import type { AutoStep } from "./auto/auto-scene"
import {
  formatElapsed,
  formatFileSize,
  PIPELINE_STAGES,
  speakerSummary,
  stageIndexOf,
  STEP_PRESENTATION,
  stepProgress,
} from "./launcher-model"

interface ProcessingCardProps {
  fileName: string
  fileSize: number
  step: AutoStep
  stepDone: number
  startedAt: number
  speakers: number | null
  onCancel: () => void
}

export function ProcessingCard({
  fileName,
  fileSize,
  step,
  stepDone,
  startedAt,
  speakers,
  onCancel,
}: ProcessingCardProps) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const tick = () => setElapsed((Date.now() - startedAt) / 1000)
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [startedAt])

  const info = STEP_PRESENTATION[step]
  const activeStage = stageIndexOf(step)
  const stepPct = Math.round(stepProgress(step, stepDone) * 100)
  const trackPct = PIPELINE_STAGES.length > 1 ? (activeStage / (PIPELINE_STAGES.length - 1)) * 100 : 100

  return (
    <section className="ed-proc-card" role="status" aria-live="polite" aria-label="Building scene from video">
      <header className="ed-proc-top">
        <div className="ed-proc-file">
          <span className="ed-proc-file-icon" aria-hidden="true">
            <Icon name="film" size={20} />
          </span>
          <div className="ed-proc-file-text">
            <strong className="ed-proc-name" title={fileName}>
              {fileName}
            </strong>
            <span className="ed-proc-meta">
              {formatFileSize(fileSize)} · {formatElapsed(elapsed)}
            </span>
          </div>
        </div>
        <Button variant="ghost" size="sm" icon="close" onClick={onCancel}>
          Cancel
        </Button>
      </header>

      <div className="ed-stepper" aria-label="Processing stages">
        <div className="ed-stepper-track" aria-hidden="true">
          <span className="ed-stepper-track-fill" style={{ width: `${trackPct}%` }} />
        </div>
        <ol className="ed-stepper-list">
          {PIPELINE_STAGES.map((stage, i) => {
            const state = i < activeStage ? "done" : i === activeStage ? "active" : "todo"
            return (
              <li key={stage.id} className={`ed-stage-node is-${state}`} aria-current={state === "active" ? "step" : undefined}>
                <span className="ed-stage-dot" aria-hidden="true">
                  <Icon name={state === "done" ? "check" : stage.icon} size={18} />
                </span>
                <span className="ed-stage-label">{stage.label}</span>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="ed-proc-hero">
        <span className="ed-proc-kicker">
          Step {activeStage + 1} of {PIPELINE_STAGES.length}
        </span>
        <div className="ed-proc-headline">
          <h2 className="ed-proc-heading">{info.label}</h2>
          <span className="ed-proc-pct">{stepPct}%</span>
        </div>
        <div
          className="ed-proc-bar"
          role="progressbar"
          aria-label={info.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stepPct}
        >
          <span className="ed-proc-bar-fill" style={{ width: `${Math.max(3, stepPct)}%` }} />
        </div>
        {info.downloadNote && (
          <p className="ed-proc-download-note">
            <Icon name="download" size={15} />
            <span>{info.downloadNote}</span>
          </p>
        )}
      </div>

      <footer className="ed-proc-footer">
        <span className="ed-proc-locked">
          <Icon name="players" size={16} />
          <span>Speaking roles: {speakerSummary(speakers)}</span>
        </span>
        <span className="ed-proc-tab-note">Keep this tab open</span>
      </footer>
    </section>
  )
}
