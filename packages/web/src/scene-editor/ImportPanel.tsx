/**
 * The custom scene editor launcher: one unified studio drop zone for
 * either a video clip or an existing .dubbl file.
 *
 * - Dropping a .dubbl file opens it straight in the editor.
 * - Dropping a video stages it with a preview, reveals "Number of speaking
 *   roles?" (Auto, or 1 to 8), and runs the in-browser AI pipeline when
 *   the player clicks Create scene.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { DUBBL_EXTENSION, oneLine, TEXT_LIMITS } from "@dubbltake/shared"
import { Button, Icon } from "../ui"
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

  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reduceMotion = useReducedMotion()

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    if (!loading) setOpeningName(null)
  }, [loading])

  const startVideo = useCallback(
    async (file: File, speakerCount: number | null) => {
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
                <StagedVideoHeader
                  key={`${view.file.name}-${view.file.size}-${view.file.lastModified}`}
                  file={view.file}
                  disabled={loading}
                  onReplace={() => inputRef.current?.click()}
                  onClear={() => setView({ kind: "idle", error: null })}
                />
                <div className="ed-workspace-divider" aria-hidden="true" />
                <SpeakerPicker value={speakers} onChange={setSpeakers} disabled={loading} />
                <div className="ed-staged-actions">
                  <Button variant="mint" size="lg" icon="play" disabled={loading} onClick={() => void startVideo(view.file, speakers)}>
                    Create scene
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

/** Shows the staged video's preview frame, name, size, duration, and quick file controls. */
function StagedVideoHeader({
  file,
  disabled,
  onReplace,
  onClear,
}: {
  file: File
  disabled: boolean
  onReplace: () => void
  onClear: () => void
}) {
  const previewUrl = useMemo(() => URL.createObjectURL(file), [file])
  const [durationSec, setDurationSec] = useState<number | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)

  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl])

  return (
    <div className="ed-staged-file">
      <div className="ed-staged-thumb" aria-hidden="true">
        {!previewFailed ? (
          <video
            src={previewUrl}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const video = e.currentTarget
              if (Number.isFinite(video.duration) && video.duration > 0) {
                setDurationSec(video.duration)
                video.currentTime = Math.min(0.5, video.duration / 4)
              }
            }}
            onError={() => setPreviewFailed(true)}
          />
        ) : (
          <Icon name="film" size={26} />
        )}
      </div>

      <div className="ed-staged-info">
        <strong className="ed-staged-name" title={file.name}>
          {file.name}
        </strong>
        <span className="ed-staged-meta">
          {formatFileSize(file.size)}
          {durationSec !== null && ` · ${formatElapsed(durationSec)}`}
        </span>
      </div>

      <div className="ed-staged-file-btns">
        <Button variant="ghost" size="sm" icon="upload" disabled={disabled} onClick={onReplace}>
          Change
        </Button>
        <Button variant="ghost" size="sm" icon="close" aria-label="Remove video" disabled={disabled} onClick={onClear} />
      </div>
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
