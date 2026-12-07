/**
 * The debug view's benchmark (bench.ts): pick hand-made .dubbl scenes, run
 * the automatic scene maker on their videos with the page's current
 * thresholds, and see how it scored against them. "Export JSON" saves the
 * whole run with every step's output, for other tools to read.
 *
 * Scripted runs: `await window.__autobench.run(files)` resolves with the
 * result (also kept at `window.__autobench.last`).
 */

import { useEffect, useRef, useState } from "react"
import { Button } from "../../../ui"
import { saveFile } from "../../../files/save-file"
import { DUBBL_EXTENSION, unpackDubbl, MEDIA_TYPES } from "@dubbltake/shared"
import { runBench, type BenchResult, type BenchRules } from "./bench"

type Status = { kind: "idle" } | { kind: "running"; scene: number; total: number; step: string; done: number } | { kind: "failed"; message: string }

interface AutobenchHook {
  run: (files: File[]) => Promise<BenchResult>
  last: BenchResult | null
  status: Status
}

declare global {
  interface Window {
    __autobench?: AutobenchHook
  }
}

interface BenchPanelProps {
  rules: BenchRules
  /** Opens a scene's video in the step-by-step debugger above. */
  onInspect: (video: File) => void
}

export function BenchPanel({ rules, onInspect }: BenchPanelProps) {
  const [files, setFiles] = useState<File[]>([])
  const [status, setStatus] = useState<Status>({ kind: "idle" })
  const [result, setResult] = useState<BenchResult | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const rulesRef = useRef(rules)
  useEffect(() => {
    rulesRef.current = rules
  }, [rules])

  async function run(list: File[]): Promise<BenchResult> {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setResult(null)
    const report = (s: Status) => {
      setStatus(s)
      if (window.__autobench) window.__autobench.status = s
    }
    report({ kind: "running", scene: 0, total: list.length, step: "starting", done: 0 })
    try {
      const out = await runBench(list, rulesRef.current, (scene, total, step, done) => report({ kind: "running", scene, total, step, done }), controller.signal)
      setResult(out)
      if (window.__autobench) window.__autobench.last = out
      report({ kind: "idle" })
      return out
    } catch (e) {
      report({ kind: "failed", message: e instanceof Error ? e.message : String(e) })
      throw e
    }
  }

  // The scripting hook, for automated runs.
  const runRef = useRef(run)
  useEffect(() => {
    runRef.current = run
  })
  useEffect(() => {
    window.__autobench = { run: (list) => runRef.current(list), last: null, status: { kind: "idle" } }
    return () => {
      abortRef.current?.abort()
      delete window.__autobench
    }
  }, [])

  async function inspect(fileName: string) {
    const file = files.find((f) => f.name === fileName)
    if (!file) return
    const pkg = await unpackDubbl(new Uint8Array(await file.arrayBuffer()))
    const bytes = pkg.files.get(pkg.manifest.media.original.sha256)
    if (bytes) onInspect(new File([bytes as BlobPart], fileName.replace(/\.[^.]+$/, ".mp4"), { type: MEDIA_TYPES.video }))
  }

  function exportJson() {
    if (!result) return
    const stamp = result.generatedAt.replace(/[:.]/g, "-")
    saveFile(new TextEncoder().encode(JSON.stringify(result, null, 1)), `autobench-${stamp}.json`, "application/json")
  }

  const running = status.kind === "running"
  const pct = (x: number) => `${Math.round(x * 100)}%`

  return (
    <section className="adb-section">
      <h3 className="ed-heading">7. Benchmark</h3>
      <p className="ed-muted">
        Pick hand-made {DUBBL_EXTENSION} scenes. Each one's video goes through the automatic scene maker with the thresholds above, and the result is
        scored against the scene's own lines and roles, taken as the truth. Score is 0 to 100; DER and WER are error rates (lower is better).
      </p>
      <div className="adb-actions">
        <Button variant="ghost" size="sm" icon="upload" disabled={running} onClick={() => input.current?.click()}>
          Pick {DUBBL_EXTENSION} files
        </Button>
        <input
          ref={input}
          type="file"
          accept={DUBBL_EXTENSION}
          multiple
          hidden
          onChange={(e) => {
            setFiles([...(e.target.files ?? [])])
            e.target.value = ""
          }}
        />
        <span className="ed-muted">{files.length ? `${files.length} picked` : "None picked"}</span>
        <Button variant="mint" size="sm" disabled={running || files.length === 0} onClick={() => void run(files).catch(() => {})}>
          Run benchmark
        </Button>
        {running && (
          <>
            <span className="adb-status">
              Scene {status.scene + 1}/{status.total}: {status.step} {pct(status.done)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => abortRef.current?.abort()}>
              Cancel
            </Button>
          </>
        )}
        {result && (
          <Button variant="ghost" size="sm" icon="download" onClick={exportJson}>
            Export JSON
          </Button>
        )}
      </div>
      {status.kind === "failed" && <p className="ed-error">{status.message}</p>}
      {result && (
        <>
          <p>
            <strong>Mean score:</strong> {result.summary.meanScore.auto} (speaker count unknown), {result.summary.meanScore.knownCount} (known)
          </p>
          <table className="adb-table">
            <thead>
              <tr>
                <th>Scene</th>
                <th>Score</th>
                <th>Score, count known</th>
                <th>Boundary F1</th>
                <th>Line F1</th>
                <th>DER</th>
                <th>DER, count known</th>
                <th>Speaker acc., truth lines</th>
                <th>WER</th>
                <th>Speakers (found / truth)</th>
                <th>Voices vs stem (dB)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {result.scenes.map((s) => {
                const a = s.variants.auto.score
                const k = s.variants.knownCount.score
                return (
                  <tr key={s.label} title={s.fileName}>
                    <td>{s.label}</td>
                    <td>{a.score}</td>
                    <td>{k.score}</td>
                    <td>{a.boundaries.f1.toFixed(2)}</td>
                    <td>{a.lines.f1.toFixed(2)}</td>
                    <td>{a.speakers.der.toFixed(2)}</td>
                    <td>{k.speakers.der.toFixed(2)}</td>
                    <td>{pct(s.variants.oracleLines.knownCount.score.speakers.speakerAccuracy)}</td>
                    <td>{a.text.wer.toFixed(2)}</td>
                    <td>
                      {a.speakers.predictedCount} / {a.speakers.truthCount}
                    </td>
                    <td>{s.diagnostics.voicesVsReferenceSiSdrDb ?? "-"}</td>
                    <td>
                      <Button variant="ghost" size="sm" onClick={() => void inspect(s.fileName)}>
                        Inspect
                      </Button>
                    </td>
                  </tr>
                )
              })}
              {result.errors.map((e) => (
                <tr key={e.label} className="is-dropped">
                  <td>{e.label}</td>
                  <td colSpan={11}>Failed: {e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
