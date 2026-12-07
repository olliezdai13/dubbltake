/**
 * Debug view for the automatic scene maker (#autodebug). Runs the same
 * steps as "Just a video" (auto-scene.ts), one at a time, and shows what
 * each produced:
 *
 * 1. The audio: the mix, the separated voices and the rest, to listen to.
 * 2. Speech detection on the voices, and the windows Whisper reads.
 * 3. Whisper's words, with the ones thrown out and why.
 * 4. The lines, with why each one starts where it does.
 * 5. Voice prints: every pair's similarity, and each clustering decision.
 * 6. A benchmark against hand-made .dubbl scenes (bench/BenchPanel.tsx).
 *
 * The pure steps' thresholds can be changed here and the result updates at
 * once (voice prints are remade in the worker when the lines move). Or drop
 * in a voices-only audio file to skip separation. Nothing leaves the
 * browser except the model downloads.
 *
 * Status: outdated. This was built for an earlier round of tuning and has
 * not kept up with the scene maker, so expect rough edges and numbers that
 * are only a loose guide. It should be reworked alongside the next round of
 * work on turning a video into a .dubbl automatically.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "../../../ui"
import { saveFile } from "../../../files/save-file"
import { DEFAULT_SPEECH_DETECTION, detectSpeech, type SpeechDetectionOptions, type TimeRange } from "../../detect-speech"
import { callWorker, readVideo, SEPARATOR_RATE, separateVoices, speechVoice, type AutoStep } from "../auto-scene"
import type { Backend } from "../protocol"
import { cachedPrints, makeScript, type MadeScript, type PrintMaker } from "../make-script"
import {
  LINE_RULES,
  SPEAKER_RULES,
  type ClusterStep,
  type LineRules,
  type SpeakerRules,
  type Word,
} from "../script-lines"
import { BenchPanel } from "../bench/BenchPanel"
import { DebugPlayer } from "./debug-player"
import { DebugTimeline, type Track } from "./DebugTimeline"
import { SimilarityMatrix } from "./SimilarityMatrix"
import "./debug.css"

const SPEAKER_COLORS = ["#ffd166", "#06d6a0", "#ff8fa3", "#8ecdf8", "#c9a7ff", "#ffb470", "#b8e986", "#f5a6e6"]
const ZOOMS = [10, 25, 50, 100, 200, 400]
const AUDIO_EXTENSIONS = /\.(wav|mp3|opus|ogg|oga|flac|m4a|aac)$/i

interface Mark {
  step: string
  at: number
}

/** Everything up to (and including) the voices: computed once per file. */
interface Source {
  fileName: string
  /** True if a voices-only file was dropped (no separation, no mix). */
  voicesOnly: boolean
  durationSec: number
  mix: AudioBuffer | null
  voices: AudioBuffer
  rest: AudioBuffer | null
  voice16: Float32Array
  separator: Backend | null
  marks: Mark[]
}

/** Whisper's words, and the speech ranges they were made from. */
interface Transcript {
  windows: TimeRange[]
  words: Word[]
  backend: Backend
  speechKey: string
  marks: Mark[]
}

type Status = { kind: "idle" } | { kind: "running"; step: string; done: number } | { kind: "failed"; message: string }


type Listen = "mix" | "voices" | "rest"

export function AutoDebug() {
  const [source, setSource] = useState<Source | null>(null)
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [status, setStatus] = useState<Status>({ kind: "idle" })
  const [speechOpts, setSpeechOpts] = useState<SpeechDetectionOptions>(DEFAULT_SPEECH_DETECTION)
  const [lineRules, setLineRules] = useState<LineRules>(LINE_RULES)
  const [speakerRules, setSpeakerRules] = useState<SpeakerRules>(SPEAKER_RULES)
  const [speakerCount, setSpeakerCount] = useState<number | null>(null)
  const [printsBusy, setPrintsBusy] = useState(false)
  const [zoom, setZoom] = useState(50)
  const [listen, setListen] = useState<Listen>("voices")
  const [selected, setSelected] = useState<{ kind: "line" | "word"; index: number } | null>(null)
  const [onlyDropped, setOnlyDropped] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const player = useMemo(() => new DebugPlayer(), [])
  useEffect(
    () => () => {
      abortRef.current?.abort()
      player.close()
    },
    [player],
  )

  // --- Running the models ---

  function tracker(marks: Mark[]) {
    return (step: AutoStep | string, done: number) => {
      if (marks.at(-1)?.step !== step) marks.push(mark(step))
      setStatus({ kind: "running", step, done })
    }
  }

  async function runFile(file: File) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setSource(null)
    setTranscript(null)
    setMade(null)
    setSelected(null)
    const marks: Mark[] = []
    const progress = tracker(marks)
    try {
      const voicesOnly = file.type.startsWith("audio/") || AUDIO_EXTENSIONS.test(file.name)
      let src: Source
      if (voicesOnly) {
        progress("decode voices file", 0)
        const voices = await decodeFile(file)
        const voice16 = await speechVoice(channelsOf(voices))
        src = { fileName: file.name, voicesOnly, durationSec: voices.duration, mix: null, voices, rest: null, voice16, separator: null, marks }
      } else {
        const { durationSec, mix } = await readVideo(file, progress, controller.signal)
        const { voices, rest, backend } = await separateVoices(mix, progress, controller.signal)
        progress("resample for speech", 0)
        const voice16 = await speechVoice(voices)
        src = {
          fileName: file.name,
          voicesOnly,
          durationSec,
          mix: toBuffer(mix),
          voices: toBuffer(voices),
          rest: toBuffer(rest),
          voice16,
          separator: backend,
          marks,
        }
      }
      marks.push(mark("end"))
      setSource(src)
      await runWhisper(src, controller)
    } catch (e) {
      if (!controller.signal.aborted) setStatus({ kind: "failed", message: e instanceof Error ? e.message : String(e) })
    }
  }

  async function runWhisper(src: Source, controller = new AbortController()) {
    abortRef.current = controller
    const marks: Mark[] = []
    const progress = tracker(marks)
    try {
      const ranges = detectSpeech(src.voice16, 16_000, speechOpts)
      const reply = await callWorker({ type: "transcribe", id: 0, voice: src.voice16, speech: ranges }, progress, controller.signal)
      if (reply.type !== "transcribed") throw new Error("Unexpected reply from the worker.")
      marks.push(mark("end"))
      setTranscript({ windows: reply.windows, words: reply.words, backend: reply.backend, speechKey: keyOf(ranges), marks })
      setStatus({ kind: "idle" })
    } catch (e) {
      if (!controller.signal.aborted) setStatus({ kind: "failed", message: e instanceof Error ? e.message : String(e) })
    }
  }

  function cancel() {
    abortRef.current?.abort()
    setStatus({ kind: "idle" })
  }

  // --- The pure steps, recomputed as the knobs move ---

  const durationSec = source?.durationSec ?? 0
  const speech = useMemo(() => (source ? detectSpeech(source.voice16, 16_000, speechOpts) : []), [source, speechOpts])
  const speechKey = keyOf(speech)
  // The script step (make-script.ts, the same code "Just a video" runs), remade as the thresholds move.
  // Voice prints come from the worker, cached per source by time range.
  const printMaker = useMemo<PrintMaker | null>(() => {
    if (!source) return null
    return cachedPrints(async (ranges) => {
      const reply = await callWorker(
        { type: "prints", id: 0, voice: source.voice16, ranges: ranges.map(({ start, end }) => ({ start, end })) },
        () => {},
        new AbortController().signal,
      )
      return reply.type === "prints" ? reply.prints : ranges.map(() => null)
    })
  }, [source])
  const [made, setMade] = useState<{ script: MadeScript; ms: number } | null>(null)
  useEffect(() => {
    if (!transcript || !printMaker) return
    let current = true
    const timer = setTimeout(async () => {
      setPrintsBusy(true)
      const started = performance.now()
      try {
        const script = await makeScript(
          { words: transcript.words, speech, durationSec },
          speakerCount,
          printMaker,
          { lines: lineRules, speakers: speakerRules },
        )
        if (current) setMade({ script, ms: performance.now() - started })
      } catch (e) {
        console.warn("Couldn't make the script", e)
      } finally {
        if (current) setPrintsBusy(false)
      }
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [transcript, printMaker, speech, durationSec, speakerCount, lineRules, speakerRules])
  const script = made?.script ?? null
  const cleaned = script?.cleaned ?? { kept: [], dropped: [] }
  const lines = script?.lines ?? []
  // Voice prints and clustering are per unit (lines before same-speaker neighbours merge).
  const clustering = script ? { speakers: script.units.map((l) => l.speaker), trace: script.clusterTrace } : null
  const prints = made && script!.units.length === script!.lines.length ? { prints: script!.prints, ms: made.ms } : null
  const speakerOf = (line: number) => lines[line]?.speaker ?? null
  const colorOf = (speaker: number | null) => (speaker === null ? "#a8aec2" : SPEAKER_COLORS[speaker % SPEAKER_COLORS.length])

  // Words: which line each kept word falls in.
  const lineOfWord = (w: Word) => lines.findIndex((l) => (w.start + w.end) / 2 >= l.start && (w.start + w.end) / 2 <= l.end)

  // --- Playback ---

  const bufferFor = (which: Listen): AudioBuffer | null => (which === "mix" ? source?.mix : which === "rest" ? source?.rest : source?.voices) ?? null
  function playFrom(sec: number, to?: number) {
    const buffer = bufferFor(listen) ?? source?.voices
    if (buffer) player.play(buffer, sec, to)
  }
  function selectLine(i: number) {
    setSelected({ kind: "line", index: i })
    playFrom(lines[i].start, lines[i].end)
  }
  function selectWord(i: number) {
    setSelected({ kind: "word", index: i })
    const w = transcript!.words[i]
    playFrom(Math.max(0, w.start - 0.1), w.end + 0.1)
  }

  // --- Timeline tracks ---

  const tracks: Track[] = []
  if (source) {
    if (source.mix) tracks.push({ kind: "wave", key: "mix", label: "Mix (original)", buffer: source.mix, color: "#a8aec2" })
    tracks.push({ kind: "wave", key: "voices", label: source.voicesOnly ? "Voices (your file)" : "Voices (HTDemucs)", buffer: source.voices, color: "#06d6a0" })
    if (source.rest) tracks.push({ kind: "wave", key: "rest", label: "No voices (mix - voices)", buffer: source.rest, color: "#8ecdf8" })
    tracks.push({
      kind: "bars",
      key: "speech",
      label: "Speech detected",
      note: "Loudness gating on the voices (detect-speech.ts)",
      bars: speech.map((r, i) => ({ key: `s${i}`, start: r.start, end: r.end, className: "is-speech", title: `${fmt(r.start)}-${fmt(r.end)}` })),
    })
  }
  if (transcript) {
    const stale = transcript.speechKey !== speechKey
    tracks.push({
      kind: "bars",
      key: "windows",
      label: stale ? "Whisper windows (old)" : "Whisper windows",
      note: "Stretches Whisper read, cut at silences",
      bars: transcript.windows.map((w, i) => ({ key: `w${i}`, start: w.start, end: w.end, label: `w${i + 1}`, className: "is-window", title: `Window ${i + 1}: ${fmt(w.start)}-${fmt(w.end)}` })),
    })
    const droppedSet = new Set(cleaned.dropped.map((d) => d.word))
    const reasonOf = new Map(cleaned.dropped.map((d) => [d.word, d.reason]))
    tracks.push({
      kind: "bars",
      key: "words",
      label: "Whisper words",
      rows: 3,
      note: "Rows 1-2: kept words. Row 3 (red): dropped",
      bars: transcript.words.map((w, i) => {
        const dropped = droppedSet.has(w)
        return {
          key: `wd${i}`,
          start: w.start,
          end: Math.max(w.end, w.start + 0.04),
          label: w.text.trim(),
          row: dropped ? 2 : i % 2,
          className: dropped ? "is-dropped" : "is-word",
          title: `"${w.text.trim()}" ${fmt(w.start)}-${fmt(w.end)}${dropped ? `, dropped: ${reasonOf.get(w)}` : ""}`,
          selected: selected?.kind === "word" && selected.index === i,
          onClick: () => selectWord(i),
        }
      }),
    })
    tracks.push({
      kind: "bars",
      key: "lines",
      label: "Lines",
      note: "Final lines, coloured by speaker. The letter is why the line starts",
      bars: lines.map((l, i) => {
        const sp = speakerOf(i)
        return {
          key: `l${i}`,
          start: l.start,
          end: l.end,
          label: `#${i + 1}${sp !== null ? ` S${sp + 1}` : ""} · ${reasonCode(l.reason)}`,
          color: colorOf(sp),
          className: "is-line",
          title: `#${i + 1} ${fmt(l.start)}-${fmt(l.end)} (${l.reason}): ${l.text}`,
          selected: selected?.kind === "line" && selected.index === i,
          onClick: () => selectLine(i),
        }
      }),
    })
  }

  // --- Export ---

  function exportJson() {
    if (!source || !transcript) return
    const round = (x: number) => Math.round(x * 1000) / 1000
    const data = {
      file: source.fileName,
      durationSec: round(durationSec),
      backends: { separator: source.separator, whisper: transcript.backend },
      timingsMs: { source: durations(source.marks), transcript: durations(transcript.marks), voicePrints: prints ? Math.round(prints.ms) : null },
      rules: { speech: speechOpts, lines: lineRules, speakers: speakerRules, speakerCount },
      speech: speech.map((r) => ({ start: round(r.start), end: round(r.end) })),
      windows: transcript.windows,
      words: transcript.words.map((w) => {
        const dropped = cleaned.dropped.find((d) => d.word === w)
        return { text: w.text, start: round(w.start), end: round(w.end), dropped: dropped?.reason ?? null }
      }),
      lines: lines.map((l, i) => ({ ...l, start: round(l.start), end: round(l.end), speaker: speakerOf(i) })),
      clustering: clustering
        ? { seeds: clustering.trace.seeds, steps: clustering.trace.steps, similarity: clustering.trace.similarity.map((row) => row.map((v) => (v === null ? null : round(v)))) }
        : null,
    }
    const name = source.fileName.replace(/\.[^.]+$/, "")
    saveFile(new TextEncoder().encode(JSON.stringify(data, null, 2)), `${name}-autodebug.json`, "application/json")
  }

  // --- Render ---

  const running = status.kind === "running"
  const stale = transcript !== null && transcript.speechKey !== speechKey
  const speakerCountFound = clustering ? new Set(clustering.speakers).size : null

  return (
    <div className="adb">
      <header className="adb-head">
        <h2 className="ed-title">Auto scene debug</h2>
        <p className="ed-muted">
          Runs the "Just a video" steps one at a time and shows what each one made. Drop a video to run everything, or a voices-only audio file to skip
          the separation. Thresholds below update the lines and speakers live.
        </p>
        <div className="adb-actions">
          <FilePick disabled={running} onFile={(f) => void runFile(f)} />
          {running && (
            <>
              <span className="adb-status">
                {status.step} {Math.round(status.done * 100)}%
              </span>
              <Button variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Button>
            </>
          )}
          {source && transcript && !running && (
            <Button variant="ghost" size="sm" icon="download" onClick={exportJson}>
              Export JSON
            </Button>
          )}
          <a className="adb-link" href="#editor">
            Back to the editor
          </a>
        </div>
        {status.kind === "failed" && (
          <p className="ed-error" role="alert">
            {status.message}
          </p>
        )}
      </header>

      <BenchPanel
        rules={{ speech: speechOpts, lines: lineRules, speakers: speakerRules }}
        onInspect={(video) => {
          window.scrollTo({ top: 0 })
          void runFile(video)
        }}
      />

      {source && (
        <section className="adb-section">
          <h3 className="ed-heading">1. Run</h3>
          <dl className="adb-facts">
            <Fact label="File" value={source.fileName} />
            <Fact label="Length" value={`${fmt(durationSec)} s`} />
            <Fact label="Voice separator" value={source.voicesOnly ? "skipped (voices file)" : (source.separator ?? "?")} />
            <Fact label="Whisper" value={transcript?.backend ?? "..."} />
            <Fact label="Cross-origin isolated (wasm threads)" value={String(globalThis.crossOriginIsolated)} />
          </dl>
          <table className="adb-table adb-table--compact">
            <thead>
              <tr>
                <th>Step</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {[...durations(source.marks), ...(transcript ? durations(transcript.marks) : [])].map((d, i) => (
                <tr key={i}>
                  <td>{d.step}</td>
                  <td>{(d.ms / 1000).toFixed(1)} s</td>
                </tr>
              ))}
              {prints && (
                <tr>
                  <td>script: lines, voice prints, speakers ({lines.length} lines)</td>
                  <td>{(prints.ms / 1000).toFixed(1)} s</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {source && (
        <section className="adb-section">
          <div className="adb-section-head">
            <h3 className="ed-heading">2. Timeline</h3>
            <label className="adb-inline">
              <span className="ed-label">Zoom</span>
              <select className="dt-input adb-select" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                {ZOOMS.map((z) => (
                  <option key={z} value={z}>
                    {z} px/s
                  </option>
                ))}
              </select>
            </label>
            <label className="adb-inline">
              <span className="ed-label">Listen to</span>
              <select className="dt-input adb-select" value={listen} onChange={(e) => setListen(e.target.value as Listen)}>
                {source.mix && <option value="mix">Mix</option>}
                <option value="voices">Voices</option>
                {source.rest && <option value="rest">No voices</option>}
              </select>
            </label>
            <Button variant="ghost" size="sm" icon="stop" onClick={() => player.stop()}>
              Stop
            </Button>
            <span className="ed-muted">Click empty space to play from there, or a word or line to play it.</span>
          </div>
          {stale && (
            <p className="adb-warn">
              Speech detection changed since Whisper ran, so the windows (and which words exist) are from the old ranges.{" "}
              <Button variant="butter" size="sm" disabled={running} onClick={() => void runWhisper(source)}>
                Re-run Whisper
              </Button>
            </p>
          )}
          <DebugTimeline durationSec={durationSec} pxPerSec={zoom} tracks={tracks} player={player} onSeek={(sec) => playFrom(sec)} />
        </section>
      )}

      {source && (
        <section className="adb-section">
          <h3 className="ed-heading">3. Thresholds</h3>
          <div className="adb-knobs">
            <Knobs
              title="Speech detection"
              note="Changes the speech ranges at once. Whisper's windows need a re-run."
              values={speechOpts}
              defaults={DEFAULT_SPEECH_DETECTION}
              onChange={setSpeechOpts}
            />
            <Knobs title="Lines" note="Which words are kept, where lines split, and their edges." values={lineRules} defaults={LINE_RULES} onChange={setLineRules} />
            <Knobs title="Speakers" note="Clustering of the voice prints." values={speakerRules} defaults={SPEAKER_RULES} onChange={setSpeakerRules}>
              <label className="adb-knob">
                <span>speaker count</span>
                <select className="dt-input adb-select" value={speakerCount ?? ""} onChange={(e) => setSpeakerCount(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Not sure</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </Knobs>
          </div>
        </section>
      )}

      {transcript && (
        <section className="adb-section">
          <h3 className="ed-heading">
            4. Lines <span className="ed-muted">({lines.length})</span>
          </h3>
          <table className="adb-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Start</th>
                <th>End</th>
                <th>Length</th>
                <th>Starts because</th>
                <th>Speaker</th>
                <th>Text</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const sp = speakerOf(i)
                return (
                  <tr key={i} className={selected?.kind === "line" && selected.index === i ? "is-selected" : ""} onClick={() => selectLine(i)}>
                    <td>{i + 1}</td>
                    <td>{fmt(l.start)}</td>
                    <td>{fmt(l.end)}</td>
                    <td>{fmt(l.end - l.start)}</td>
                    <td>{l.reason}</td>
                    <td>
                      <span className="adb-chip" style={{ background: colorOf(sp) }}>
                        {sp === null ? (printsBusy ? "..." : "?") : `S${sp + 1}`}
                      </span>
                      {prints && prints.prints[i] === null && <span className="ed-muted"> no print</span>}
                    </td>
                    <td>{l.text}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      {transcript && (
        <section className="adb-section">
          <div className="adb-section-head">
            <h3 className="ed-heading">
              5. Words <span className="ed-muted">({transcript.words.length} from Whisper, {cleaned.dropped.length} dropped)</span>
            </h3>
            <label className="adb-inline">
              <input type="checkbox" checked={onlyDropped} onChange={(e) => setOnlyDropped(e.target.checked)} />
              <span>Only dropped</span>
            </label>
          </div>
          <div className="adb-scroll-table">
            <table className="adb-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Word</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Status</th>
                  <th>Line</th>
                </tr>
              </thead>
              <tbody>
                {transcript.words.map((w, i) => {
                  const dropped = cleaned.dropped.find((d) => d.word === w)
                  if (onlyDropped && !dropped) return null
                  const line = dropped ? -1 : lineOfWord(w)
                  return (
                    <tr key={i} className={`${dropped ? "is-dropped" : ""}${selected?.kind === "word" && selected.index === i ? " is-selected" : ""}`} onClick={() => selectWord(i)}>
                      <td>{i + 1}</td>
                      <td>{w.text.trim() || "(empty)"}</td>
                      <td>{fmt(w.start)}</td>
                      <td>{fmt(w.end)}</td>
                      <td>{dropped ? `dropped: ${dropped.reason}` : "kept"}</td>
                      <td>{line >= 0 ? `#${line + 1}` : "-"}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {transcript && (
        <section className="adb-section">
          <h3 className="ed-heading">
            6. Speakers{" "}
            <span className="ed-muted">
              {printsBusy ? "(making voice prints...)" : speakerCountFound !== null ? `(${speakerCountFound} found${speakerCount ? `, ${speakerCount} asked for` : ""})` : ""}
            </span>
          </h3>
          {clustering ? (
            <div className="adb-speakers">
              <SimilarityMatrix
                similarity={clustering.trace.similarity}
                speakers={clustering.speakers}
                colorOf={colorOf}
                threshold={speakerRules.sameSpeakerSimilarity}
                selected={selected?.kind === "line" ? selected.index : null}
                onSelect={selectLine}
              />
              <div>
                <h4 className="ed-label">Clustering steps</h4>
                <p className="ed-muted">
                  Seeds (lines of {speakerRules.minReliableSec} s or more, clustered first): {clustering.trace.seeds.map((i) => `#${i + 1}`).join(", ") || "none"}
                </p>
                <ol className="adb-steps">
                  {clustering.trace.steps.map((step, i) => (
                    <li key={i}>{describeStep(step)}</li>
                  ))}
                </ol>
              </div>
            </div>
          ) : (
            <p className="ed-muted">{lines.length ? "Making voice prints..." : "No lines."}</p>
          )}
        </section>
      )}
    </div>
  )
}

// --- Pieces ---

function FilePick({ disabled, onFile }: { disabled: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button variant="mint" size="sm" icon="upload" disabled={disabled} onClick={() => input.current?.click()}>
        Pick a video or voices file
      </Button>
      <input
        ref={input}
        type="file"
        accept="video/*,audio/*,.mkv,.mov,.opus,.flac"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) onFile(file)
        }}
      />
    </>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="adb-fact">
      <dt className="ed-label">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function Knobs<T extends { [K in keyof T]: number }>({
  title,
  note,
  values,
  defaults,
  onChange,
  children,
}: {
  title: string
  note: string
  values: T
  defaults: T
  onChange: (next: T) => void
  /** Extra controls at the end of the box. */
  children?: ReactNode
}) {
  const changed = (Object.keys(values) as (keyof T)[]).some((k) => values[k] !== defaults[k])
  return (
    <fieldset className="adb-knobset">
      <legend className="ed-label">{title}</legend>
      <p className="ed-muted">{note}</p>
      {(Object.keys(values) as (keyof T & string)[]).map((k) => (
        <label key={k} className={`adb-knob${values[k] !== defaults[k] ? " is-changed" : ""}`}>
          <span>{k}</span>
          <input
            className="dt-input"
            type="number"
            step="any"
            value={values[k]}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (e.target.value !== "" && Number.isFinite(v)) onChange({ ...values, [k]: v })
            }}
          />
        </label>
      ))}
      {children}
      {changed && (
        <Button variant="ghost" size="sm" onClick={() => onChange(defaults)}>
          Reset
        </Button>
      )}
    </fieldset>
  )
}

// --- Helpers ---

function describeStep(step: ClusterStep): string {
  const g = (members: number[]) => `{${members.map((i) => `#${i + 1}`).join(", ")}}`
  switch (step.kind) {
    case "merge":
      return `Merged ${g(step.a)} + ${g(step.b)} (similarity ${step.similarity.toFixed(2)})`
    case "stop":
      return `Stopped: the most similar remaining pair is ${step.best.toFixed(2)}, under the threshold ${step.threshold}`
    case "fold":
      return `Folded small speaker ${g(step.group)} (${step.seconds.toFixed(1)} s) into ${g(step.into)} (similarity ${step.similarity.toFixed(2)})`
    case "keep-small":
      return `Kept small speaker ${g(step.group)} (${step.seconds.toFixed(1)} s) apart: best match only ${step.best.toFixed(2)}`
    case "nearest":
      return `Short line #${step.line + 1} joined ${g(step.into)} (similarity to its average ${step.similarity.toFixed(2)})`
    case "neighbour":
      return `Line #${step.line + 1} had no voice print: took line #${step.from + 1}'s speaker`
  }
}

/** One letter for why a line starts: F first, P pause, S sentence, L long at punctuation, X too long. */
function reasonCode(reason: string): string {
  if (reason.startsWith("first")) return "F"
  if (reason.startsWith("pause")) return "P"
  if (reason.startsWith("sentence")) return "S"
  if (reason.startsWith("long")) return "L"
  return "X"
}

function mark(step: string): Mark {
  return { step, at: performance.now() }
}

function durations(marks: Mark[]): { step: string; ms: number }[] {
  return marks.slice(0, -1).map((m, i) => ({ step: m.step, ms: marks[i + 1].at - m.at }))
}

function keyOf(ranges: readonly { start: number; end: number }[]): string {
  return ranges.map((r) => `${r.start.toFixed(3)}-${r.end.toFixed(3)}`).join(",")
}

function fmt(sec: number): string {
  return sec.toFixed(2)
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  const left = buffer.getChannelData(0)
  return [left, buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left]
}

function toBuffer(channels: readonly Float32Array[]): AudioBuffer {
  const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: SEPARATOR_RATE })
  channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return buffer
}

async function decodeFile(file: File): Promise<AudioBuffer> {
  try {
    return await new OfflineAudioContext(2, 1, SEPARATOR_RATE).decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error(`Couldn't decode ${file.name} as audio.`)
  }
}
