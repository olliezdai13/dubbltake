/**
 * The custom scene editor launcher: one unified studio drop zone for
 * either a video clip or an existing .dubbl file.
 *
 * - Dropping a .dubbl file opens it straight in the editor.
 * - Dropping a video stages it: trim it to the part wanted first (only that
 *   part is processed and saved, so it's quicker), pick the "Number of
 *   speaking roles?" (Auto, or 1 to 8), then Create scene runs the
 *   in-browser AI pipeline.
 */

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { DUBBL_EXTENSION, NEW_SCENE_MAX_DURATION_MS, oneLine, TEXT_LIMITS } from "@dubbltake/shared"
import { Button, Icon, StableLabel } from "../ui"
import { makeAutoScene, type AutoSceneDraft, type AutoStep } from "./auto/auto-scene"
import {
  classifyLauncherFile,
  formatElapsed,
  formatFileSize,
  LAUNCHER_ACCEPT,
  prettySceneName,
  VIDEO_FORMAT_LABELS,
} from "./launcher-model"
import { ProcessingCard } from "./ProcessingCard"
import { SpeakerPicker } from "./SpeakerPicker"
import { useSpaceToPlay } from "./space-to-play"
import { TrimBar } from "./TrimBar"
import { initialTrim, isWholeVideo, MAX_TRIM_MS, MIN_TRIM_MS, tooShortMessage, trimLength, trimProblem, type TrimRange } from "./trim-model"

interface ImportPanelProps {
  /** Shown when opening a .dubbl or loading a freshly built scene fails. */
  error: string | null
  /** True while the parent Editor is decoding an opened .dubbl or draft. */
  loading: boolean
  /** A scene made from a video, to open as a draft. */
  onAutoReady: (draft: AutoSceneDraft, title: string) => void
  /** An existing .dubbl scene to open straight in the editor. */
  onOpenDubbl: (file: File) => void
}

type LauncherView =
  | { kind: "idle"; error: string | null }
  | { kind: "staged"; file: File; error: string | null }
  | { kind: "running"; file: File; step: AutoStep; done: number; startedAt: number }

export function ImportPanel({ error, loading, onAutoReady, onOpenDubbl }: ImportPanelProps) {
  const [speakers, setSpeakers] = useState<number | null>(null)
  const [view, setView] = useState<LauncherView>({ kind: "idle", error: null })
  const [openingName, setOpeningName] = useState<string | null>(null)
  const [draggingOver, setDraggingOver] = useState(false)
  /** The staged video's length and the part of it to keep. Null until its length is known, or if it can't be previewed. */
  const [trim, setTrim] = useState<{ file: File; durationMs: number; range: TrimRange } | null>(null)
  /** The staged video can't be previewed here (so it can't be trimmed either). */
  const [noPreview, setNoPreview] = useState<File | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reduceMotion = useReducedMotion()

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    if (!loading) setOpeningName(null)
  }, [loading])

  const startVideo = useCallback(
    async (file: File, speakerCount: number | null, keep: TrimRange | null) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const startedAt = Date.now()
      setView({ kind: "running", file, step: "video", done: 0, startedAt })
      try {
        const draft = await makeAutoScene(
          file,
          speakerCount,
          (step, done) => {
            if (!controller.signal.aborted) {
              setView({ kind: "running", file, step, done, startedAt })
            }
          },
          controller.signal,
          keep,
        )
        if (controller.signal.aborted) return
        setView({ kind: "idle", error: null })
        const title = oneLine(prettySceneName(file.name), TEXT_LIMITS.sceneTitle) || "New scene"
        onAutoReady(draft, title)
      } catch (e) {
        if (controller.signal.aborted) return
        console.warn("Couldn't make the scene", e)
        setView({
          kind: "staged",
          file,
          error: `Couldn't build a scene from "${file.name}". ${e instanceof Error ? e.message : String(e)}`,
        })
      } finally {
        if (abortRef.current === controller) abortRef.current = null
      }
    },
    [onAutoReady],
  )

  const handleFile = useCallback(
    (file: File) => {
      if (loading || view.kind === "running") return
      const kind = classifyLauncherFile(file)
      if (kind === "dubbl") {
        setView({ kind: "idle", error: null })
        setOpeningName(file.name)
        onOpenDubbl(file)
        return
      }
      if (kind === "video") {
        setView({ kind: "staged", file, error: null })
        return
      }
      setView((prev) => ({
        ...(prev.kind === "staged" ? { kind: "staged", file: prev.file } : { kind: "idle" }),
        error: `"${file.name}" isn't a supported video or ${DUBBL_EXTENSION} file. Try MP4, MOV, MKV, WebM, or a ${DUBBL_EXTENSION} scene.`,
      }))
    },
    [loading, onOpenDubbl, view.kind],
  )

  // Window-wide drag feedback while not running so dropping anywhere opens or swaps the file.
  useEffect(() => {
    if (view.kind === "running" || loading) {
      setDraggingOver(false)
      return
    }
    let depth = 0
    const hasFiles = (e: globalThis.DragEvent) => Boolean(e.dataTransfer?.types.includes("Files"))
    const onEnter = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth += 1
      setDraggingOver(true)
    }
    const onOver = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
    }
    const onLeave = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDraggingOver(false)
    }
    const onDrop = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDraggingOver(false)
      const file = e.dataTransfer?.files[0]
      if (file) handleFile(file)
    }
    window.addEventListener("dragenter", onEnter)
    window.addEventListener("dragover", onOver)
    window.addEventListener("dragleave", onLeave)
    window.addEventListener("drop", onDrop)
    return () => {
      window.removeEventListener("dragenter", onEnter)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("dragleave", onLeave)
      window.removeEventListener("drop", onDrop)
    }
  }, [handleFile, loading, view.kind])

  function cancel() {
    abortRef.current?.abort()
    setView((prev) => (prev.kind === "running" ? { kind: "staged", file: prev.file, error: null } : { kind: "idle", error: null }))
  }

  function onDropZoneDrop(e: DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setDraggingOver(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  const activeError = (view.kind !== "running" ? view.error : null) ?? error
  const stagedTrim = view.kind === "staged" && trim?.file === view.file ? trim : null
  /** Why the video can't be made into a scene as trimmed, if it can't. */
  const stagedProblem = stagedTrim && (isWholeVideo(stagedTrim.range, stagedTrim.durationMs) && stagedTrim.durationMs < MIN_TRIM_MS ? tooShortMessage() : trimProblem(stagedTrim.range, stagedTrim.durationMs))
  const swapMotion = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: reduceMotion ? 0 : -8 },
    transition: { duration: reduceMotion ? 0 : 0.18 },
  }

  return (
    <div className="ed-launcher">
      <header className="ed-launcher-head">
        <div className="ed-launcher-title-wrap">
          <span className="ed-launcher-badge" aria-hidden="true">
            <Icon name="custom" size={22} />
          </span>
          <h1 className="ed-title">Scene editor</h1>
        </div>
        <span className="ed-privacy-pill" aria-label="Private, processed on your device">
          <Icon name="lock" size={14} />
          <span>Private · On-device</span>
        </span>
      </header>

      <input
        ref={inputRef}
        type="file"
        accept={LAUNCHER_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) handleFile(file)
        }}
      />

      <AnimatePresence mode="wait" initial={false}>
        {view.kind === "running" ? (
          <motion.div key="running" {...swapMotion}>
            <ProcessingCard
              fileName={view.file.name}
              fileSize={view.file.size}
              step={view.step}
              stepDone={view.done}
              startedAt={view.startedAt}
              speakers={speakers}
              onCancel={cancel}
            />
          </motion.div>
        ) : (
          <motion.div key={view.kind} className="ed-launcher-body" {...swapMotion}>
            {view.kind === "idle" ? (
              <section className={`ed-workspace${draggingOver ? " is-over" : ""}`}>
                <button
                  type="button"
                  className={`ed-dropzone${draggingOver ? " is-over" : ""}${loading ? " is-loading" : ""}`}
                  disabled={loading}
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDraggingOver(true)
                  }}
                  onDrop={onDropZoneDrop}
                >
                  <span className="ed-drop-emblem" aria-hidden="true">
                    <span className="ed-drop-disc ed-drop-disc--video">
                      <Icon name={loading ? "custom" : "film"} size={30} />
                    </span>
                    {!loading && (
                      <span className="ed-drop-disc ed-drop-disc--dubbl">
                        <Icon name="custom" size={16} />
                      </span>
                    )}
                  </span>

                  {loading ? (
                    <>
                      <span className="ed-drop-title">{openingName ? `Opening ${openingName}...` : "Opening scene..."}</span>
                      <span className="ed-drop-loading-bar" aria-hidden="true">
                        <span />
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="ed-drop-title">{draggingOver ? "Drop to open" : "Drop a video or .dubbl file"}</span>
                      <span className="ed-format-row" aria-label="Supported formats: MP4, MOV, MKV, WebM, or .dubbl">
                        {VIDEO_FORMAT_LABELS.map((fmt) => (
                          <span key={fmt} className="ed-format-chip">
                            {fmt}
                          </span>
                        ))}
                        <span className="ed-format-or" aria-hidden="true">
                          or
                        </span>
                        <span className="ed-format-chip is-dubbl">
                          <Icon name="custom" size={12} />
                          {DUBBL_EXTENSION}
                        </span>
                      </span>
                      <span className="dt-btn dt-btn--mint dt-btn--md ed-drop-cta" aria-hidden="true">
                        <Icon name="upload" size={18} />
                        <span>Choose file</span>
                      </span>
                    </>
                  )}
                </button>
              </section>
            ) : (
              <section className={`ed-workspace ed-staged${draggingOver ? " is-over" : ""}`}>
                <StagedVideo
                  key={`${view.file.name}-${view.file.size}-${view.file.lastModified}`}
                  file={view.file}
                  trim={stagedTrim}
                  noPreview={noPreview === view.file}
                  disabled={loading}
                  // Coming back to the same video (after cancelling or a failed run) keeps the part chosen.
                  onDuration={(durationMs) =>
                    setTrim((prev) => (prev?.file === view.file && prev.durationMs === durationMs ? prev : { file: view.file, durationMs, range: initialTrim(durationMs) }))
                  }
                  onTrim={(range) => setTrim((prev) => (prev && prev.file === view.file ? { ...prev, range } : prev))}
                  onNoPreview={() => setNoPreview(view.file)}
                  onReplace={() => inputRef.current?.click()}
                  onClear={() => setView({ kind: "idle", error: null })}
                />
                <div className="ed-workspace-divider" aria-hidden="true" />
                <SpeakerPicker value={speakers} onChange={setSpeakers} disabled={loading} />
                <div className="ed-staged-actions">
                  <Button
                    variant="mint"
                    size="lg"
                    icon="play"
                    disabled={loading || (!stagedTrim && noPreview !== view.file) || stagedProblem !== null}
                    title={stagedProblem ?? undefined}
                    onClick={() => void startVideo(view.file, speakers, stagedTrim && !isWholeVideo(stagedTrim.range, stagedTrim.durationMs) ? stagedTrim.range : null)}
                  >
                    {stagedTrim && !isWholeVideo(stagedTrim.range, stagedTrim.durationMs) ? `Create scene from ${formatElapsed(Math.round(trimLength(stagedTrim.range) / 1000))}` : "Create scene"}
                  </Button>
                </div>
              </section>
            )}

            {activeError && (
              <div className="ed-launcher-alert" role="alert">
                <p className="ed-launcher-alert-text">{activeError}</p>
              </div>
            )}

            <WorkflowStrip />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * The staged video: its name, size and length with quick file controls, then
 * a preview to trim it on. Only the part kept is processed and saved.
 */
const PLAY_LABELS = ["Play", "Pause"] as const

function StagedVideo({
  file,
  trim,
  noPreview,
  disabled,
  onDuration,
  onTrim,
  onNoPreview,
  onReplace,
  onClear,
}: {
  file: File
  trim: { durationMs: number; range: TrimRange } | null
  noPreview: boolean
  disabled: boolean
  onDuration: (durationMs: number) => void
  onTrim: (range: TrimRange) => void
  onNoPreview: () => void
  onReplace: () => void
  onClear: () => void
}) {
  // Made and revoked by one effect, so a remount (React's development double run included) never keeps a revoked URL.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const now = useCallback(() => (videoRef.current ? videoRef.current.currentTime * 1000 : 0), [])
  const seek = useCallback((ms: number) => {
    const video = videoRef.current
    if (!video) return
    if (!video.paused) video.pause()
    video.currentTime = ms / 1000
  }, [])

  /** Plays the part kept: from its start if the playhead is outside it, stopping at its end. */
  function togglePlay() {
    const video = videoRef.current
    if (!video || !trim) return
    if (!video.paused) return video.pause()
    const at = video.currentTime * 1000
    if (at < trim.range.startMs || at >= trim.range.endMs - 50) video.currentTime = trim.range.startMs / 1000
    void video.play()
  }

  useSpaceToPlay(trim !== null && !noPreview, () => {
    if (!disabled) togglePlay()
  })

  const tooLong = trim !== null && trim.durationMs > MAX_TRIM_MS
  const tooShort = trim !== null && trim.durationMs < MIN_TRIM_MS

  return (
    <div className="ed-staged-video">
      <div className="ed-staged-file">
        <div className="ed-staged-info">
          <strong className="ed-staged-name" title={file.name}>
            {file.name}
          </strong>
          <span className="ed-staged-meta">
            {formatFileSize(file.size)}
            {trim && ` · ${formatElapsed(trim.durationMs / 1000)}`}
          </span>
        </div>

        <div className="ed-staged-file-btns">
          <Button variant="ghost" size="sm" icon="upload" disabled={disabled} onClick={onReplace}>
            Change
          </Button>
          <Button variant="ghost" size="sm" icon="close" aria-label="Remove video" disabled={disabled} onClick={onClear} />
        </div>
      </div>

      <div className="ed-workspace-divider" aria-hidden="true" />

      <div className="ed-speakers-meta ed-trim-head">
        <span className="ed-speakers-title">
          <Icon name="trim" size={18} />
          <span>Trim to the part you want</span>
        </span>
        <span className="ed-speakers-sub">
          {noPreview
            ? "This browser can't preview this video, so the whole video will be used."
            : tooShort
              ? `${tooShortMessage()} This video is too short to use.`
              : tooLong
              ? `Scenes can be up to ${NEW_SCENE_MAX_DURATION_MS / 60_000} minutes, so only part of this video can be kept. Move the handles to choose which.`
              : "Only the part you keep is processed and saved, so trimming close to the lines is quicker."}
        </span>
      </div>

      {!noPreview && (
        <div className="ed-staged-preview">
          <div className="ed-staged-screen">
            <video
              ref={videoRef}
              src={previewUrl ?? undefined}
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const video = e.currentTarget
                if (Number.isFinite(video.duration) && video.duration > 0) {
                  onDuration(Math.round(video.duration * 1000))
                  video.currentTime = Math.min(0.5, video.duration / 4)
                } else onNoPreview()
              }}
              onError={onNoPreview}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => {
                if (trim && !e.currentTarget.paused && e.currentTarget.currentTime * 1000 >= trim.range.endMs) e.currentTarget.pause()
              }}
              onClick={togglePlay}
            />
          </div>
          {trim && (
            <div className="ed-staged-trim">
              <Button variant="mint" size="sm" icon={playing ? "pause" : "play"} disabled={disabled} onClick={togglePlay}>
                <StableLabel current={playing ? "Pause" : "Play"} labels={PLAY_LABELS} />
              </Button>
              <TrimBar durationMs={trim.durationMs} value={trim.range} onChange={onTrim} onSeek={seek} now={now} disabled={disabled} fineTune />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Visual summary of how the scene editor turns a video into a playable scene. */
function WorkflowStrip() {
  return (
    <section className="ed-how" aria-labelledby="ed-how-heading">
      <div className="ed-how-head">
        <h2 className="ed-how-title" id="ed-how-heading">
          How it works
        </h2>
        <p className="ed-how-body">
          Drop in one of your own videos (or grab a clip with a third-party video downloader), and AI running in your browser will prepare it for dubbing. After automatic processing, you will touch up the scene in a manual editor to make sure it&apos;s ready to play!
        </p>
      </div>

      <ol className="ed-flow" aria-label="Scene creation steps">
        <li className="ed-flow-step">
          <span className="ed-flow-label">
            <span>
              Remove{" "}
              <span className="ed-flow-tail">
                voices <Icon name="sparkle" size={14} className="ed-flow-icon is-ai" />
              </span>
            </span>
          </span>
          <div className="ed-flow-art ed-flow-art--split" aria-hidden="true">
            <span className="ed-mini-track is-voice">
              <Icon name="mic" size={12} />
              <span className="ed-mini-bars">
                <i style={{ height: "55%" }} />
                <i style={{ height: "95%" }} />
                <i style={{ height: "70%" }} />
                <i style={{ height: "45%" }} />
                <i style={{ height: "85%" }} />
                <i style={{ height: "60%" }} />
              </span>
            </span>
            <span className="ed-mini-track is-sfx">
              <Icon name="volume" size={12} />
              <span className="ed-mini-bars">
                <i style={{ height: "35%" }} />
                <i style={{ height: "50%" }} />
                <i style={{ height: "40%" }} />
                <i style={{ height: "60%" }} />
                <i style={{ height: "30%" }} />
                <i style={{ height: "45%" }} />
              </span>
            </span>
          </div>
        </li>

        <li className="ed-flow-arrow" aria-hidden="true">
          <Icon name="next" size={16} />
        </li>

        <li className="ed-flow-step">
          <span className="ed-flow-label">
            <span className="ed-flow-tail">
              Transcription <Icon name="sparkle" size={14} className="ed-flow-icon is-ai" />
            </span>
          </span>
          <div className="ed-flow-art ed-flow-art--transcript" aria-hidden="true">
            <span className="ed-mini-caption">
              <i style={{ width: "36%" }} />
              <i style={{ width: "52%" }} />
            </span>
            <span className="ed-mini-caption">
              <i style={{ width: "62%" }} />
              <i style={{ width: "26%" }} />
            </span>
            <span className="ed-mini-caption">
              <i style={{ width: "44%" }} />
              <i style={{ width: "32%" }} />
            </span>
          </div>
        </li>

        <li className="ed-flow-arrow" aria-hidden="true">
          <Icon name="next" size={16} />
        </li>

        <li className="ed-flow-step">
          <span className="ed-flow-label">
            <span>
              Speaker{" "}
              <span className="ed-flow-tail">
                identification <Icon name="sparkle" size={14} className="ed-flow-icon is-ai" />
              </span>
            </span>
          </span>
          <div className="ed-flow-art ed-flow-art--speakers" aria-hidden="true">
            <span className="ed-mini-line">
              <i className="ed-mini-dot" style={{ background: "#ffd166" }} />
              <i className="ed-mini-bar" style={{ width: "68%" }} />
            </span>
            <span className="ed-mini-line">
              <i className="ed-mini-dot" style={{ background: "#06d6a0" }} />
              <i className="ed-mini-bar" style={{ width: "84%" }} />
            </span>
            <span className="ed-mini-line">
              <i className="ed-mini-dot" style={{ background: "#ff8fa3" }} />
              <i className="ed-mini-bar" style={{ width: "56%" }} />
            </span>
          </div>
        </li>

        <li className="ed-flow-arrow" aria-hidden="true">
          <Icon name="next" size={16} />
        </li>

        <li className="ed-flow-step">
          <span className="ed-flow-label">
            <span>
              Manual check &amp;{" "}
              <span className="ed-flow-tail">
                export <Icon name="check" size={14} className="ed-flow-icon is-manual" />
              </span>
            </span>
          </span>
          <div className="ed-flow-art ed-flow-art--export" aria-hidden="true">
            <span className="ed-mini-dubbl">
              <Icon name="custom" size={14} />
              <span>{DUBBL_EXTENSION}</span>
            </span>
            <span className="ed-mini-check">
              <Icon name="check" size={12} />
            </span>
          </div>
        </li>
      </ol>
    </section>
  )
}
