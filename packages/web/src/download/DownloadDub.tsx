import type { ReactNode } from "react"
import type { KeptDub, ScenePackage } from "@dubbltake/shared"
import { analytics } from "../analytics"
import { Button } from "../ui"
import { dubFileName, dubTags } from "./dub-credits"
import { useDubDownloads, useDubJob } from "./dub-downloads-context"
import "./download.css"
import { DubRenderUnsupportedError, renderDub } from "./render-dub"

export interface DownloadDubProps {
  /** The round's dub, from ClientView.dubs. */
  dub: KeptDub
  /** Its scene's files. */
  scene: ScenePackage
  /** A take's file by sha256, if this player has it (GameClient.getTake). */
  getTake: (sha256: string) => Uint8Array | undefined
  /** A small button and status line, for a list of several dubs. */
  compact?: boolean
  /**
   * What this dub is, e.g. its scene's name. The Download button sits on its
   * right, top-aligned, and a long label wraps in its own column; the status
   * and credits go below, full width.
   */
  label?: ReactNode
}

/**
 * "Download the dubbed scene": renders the round, as the reveal plays it,
 * to an MP4 in this browser (render-dub.ts) and saves it, with the scene's
 * credits and cover in the file's metadata (the game shows credits in the
 * lobby, behind each scene's (?) button). The video is made by the room's DubDownloads, not this
 * component, so it keeps going when the screen changes, and any screen
 * listing the same dub shows where it's at.
 */
export function DownloadDub({ dub, scene, getTake, compact = false, label }: DownloadDubProps) {
  const store = useDubDownloads()
  const job = useDubJob(dub.key)
  const { title } = scene.manifest

  function download() {
    const now = new Date()
    analytics.track("download_clicked")
    store.start({
      key: dub.key,
      fileName: dubFileName(title, now),
      make: async (signal, onProgress) => {
        const seconds = () => Math.round((Date.now() - now.getTime()) / 1000)
        try {
          const made = await renderDub({ scene, cast: dub.cast, dubs: dub.dubs, getTake, tags: dubTags(scene.manifest, now), onProgress, signal })
          analytics.track("download_result", { result: "ok", seconds: seconds() })
          return made
        } catch (e) {
          const result = signal.aborted ? "cancelled" : e instanceof DubRenderUnsupportedError ? "unsupported" : "error"
          analytics.track("download_result", { result, seconds: seconds() })
          if (signal.aborted) throw e
          console.warn("Couldn't make the dubbed scene", e)
          throw new Error(e instanceof DubRenderUnsupportedError ? e.message : `Something went wrong (${e instanceof Error ? e.message : String(e)}).`)
        }
      },
    })
  }

  const downloadButton = (
    <Button variant="butter" size={compact ? "sm" : "md"} icon="download" onClick={download}>
      Download
    </Button>
  )
  const cancelButton = (
    <Button variant="ghost" size="sm" onClick={() => store.cancel(dub.key)}>
      Cancel
    </Button>
  )

  return (
    <section className={`dl${compact ? " dl--compact" : ""}`}>
      {!compact && <h3 className="dl-title">Keep it</h3>}
      {label !== undefined && (
        <div className="dl-head">
          <div className="dl-label">{label}</div>
          {job === null && <span className="dl-head-action">{downloadButton}</span>}
        </div>
      )}
      {job === null && label === undefined && (
        <div className="dl-row">
          {downloadButton}
          {!compact && <span className="dl-note">The video is made here in your browser, so it may take a moment.</span>}
        </div>
      )}
      {job?.state === "queued" && (
        <div className="dl-row" role="status">
          <span className="dl-note">Waiting for the other videos...</span>
          {cancelButton}
        </div>
      )}
      {job?.state === "making" && (
        <div className="dl-row" role="status">
          <span className="dl-progress" aria-label={`${Math.round(job.done * 100)}%`}>
            <span className="dl-progress-fill" style={{ transform: `scaleX(${job.done})` }} />
          </span>
          <span className="dl-note">{job.stage === "mixing" ? "Mixing..." : "Making the video..."}</span>
          {cancelButton}
        </div>
      )}
      {job?.state === "ready" && (
        <div className="dl-row" role="status">
          <span className="dl-done">Saved!</span>
          <a className="dl-link" href={job.url} download={job.fileName}>
            Save again
          </a>
          {job.missingTakes > 0 && (
            <span className="dl-note">
              {job.missingTakes === 1 ? "1 take" : `${job.missingTakes} takes`} never reached you, so {job.missingTakes === 1 ? "that line is" : "those lines are"}{" "}
              silent.{" "}
              <button type="button" className="dl-link" onClick={download}>
                Make it again
              </button>
            </span>
          )}
        </div>
      )}
      {job?.state === "failed" && (
        <div className="dl-row" role="alert">
          <span className="dl-note">Couldn't make the video. {job.message}</span>
          <Button variant="ghost" size="sm" onClick={download}>
            Try again
          </Button>
        </div>
      )}
    </section>
  )
}
