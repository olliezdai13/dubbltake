import { useEffect, useState, type ReactNode } from "react"
import { useHubView, useLibraryUi } from "../../../library/library-ui"
import { storageLeft } from "../../../library/open-library"
import { Button } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { plural } from "../lobby-model"
import { SceneGrid, SceneSearch } from "./AllScenes"
import { formatSize, matchesQuery, type BrowserScene } from "./browser-model"

/**
 * Your custom scenes, the page behind its shelf's "See all and manage"
 * (and the landing page's Your scenes). The one place to look after them:
 * a bar that says they're kept in this browser only, with how much they
 * take and Download all (.zip), to keep a copy or move them to another
 * browser; then a search and every scene, newest first, after the upload
 * card. Each scene's ⋯ menu downloads or removes it.
 */
export function YourCustomScenes({ scenes, tile, upload }: { scenes: readonly BrowserScene[]; tile: (scene: BrowserScene) => ReactNode; upload: ReactNode }) {
  const ui = useLibraryUi()
  const hub = useHubView(ui?.hub)
  const [query, setQuery] = useState("")
  const left = useStorageLeft(scenes.length)
  const usage = hub.library?.usage() ?? { scenes: 0, bytes: 0 }
  const { exportJob } = hub
  const exporting = exportJob?.state === "running"
  const percent = exportJob ? (100 * exportJob.progress.bytes) / Math.max(1, exportJob.progress.totalBytes) : 0
  const shown = scenes.filter((s) => matchesQuery(query, s))

  // How Download all went shows for a moment, then tidies itself away.
  useEffect(() => {
    if (!exportJob || exportJob.state === "running") return
    const timer = window.setTimeout(() => ui?.hub.dismissExport(), 6000)
    return () => window.clearTimeout(timer)
  }, [exportJob, ui])

  return (
    <div className="sb-yours">
      <div className="sb-keep">
        <span className="sb-keep-what">
          <strong>Kept in this browser only</strong>
          <span>
            {plural(usage.scenes, "scene")}
            {usage.scenes > 0 && <> · {formatSize(usage.bytes)}</>}
            {left !== null && hub.library?.storage.kind !== "memory" && <> · {formatSize(left)} free</>}. Clearing your browser&apos;s data deletes them.
          </span>
        </span>
        {exporting ? (
          <span className="sb-keep-export" role="status">
            <span>Saving {Math.round(percent)}%</span>
            <span className="sb-keep-bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </span>
            <Button variant="ghost" size="sm" icon="stop" onClick={() => ui?.hub.cancelExport()}>
              Stop
            </Button>
          </span>
        ) : (
          <Button variant="ghost" size="sm" icon="download" disabled={scenes.length === 0} onClick={() => ui?.hub.exportAll()}>
            Download all (.zip)
          </Button>
        )}
      </div>
      {exportJob?.state === "done" && (
        <p className="sb-keep-note" role="status">
          Saved {plural(exportJob.progress.totalScenes, "scene")} in one .zip. Check your downloads.
        </p>
      )}
      {exportJob?.state === "failed" && (
        <p className="sb-keep-note is-warn" role="alert">
          Download all failed: {exportJob.error ?? "something went wrong"}
        </p>
      )}
      {hub.library?.storage.kind === "memory" && (
        <p className="sb-keep-note is-warn" role="note">
          <LobbyIcon name="warning" size={16} /> This browser can&apos;t keep scenes (a private window?), so they&apos;ll go when you close the tab.
        </p>
      )}
      {hub.cleared > 0 && (
        <p className="sb-keep-note is-warn" role="note">
          <LobbyIcon name="warning" size={16} /> {plural(hub.cleared, "scene")} {hub.cleared === 1 ? "was" : "were"} cleared by your browser.{" "}
          <button type="button" className="sb-link" onClick={() => ui?.hub.dismissCleared()}>
            OK
          </button>
        </p>
      )}
      {scenes.length > 0 && <SceneSearch value={query} onChange={setQuery} placeholder={`Search your ${plural(scenes.length, "scene")}`} />}
      {scenes.length === 0 ? (
        <>
          <ul className="sb-grid" aria-label="Your custom scenes">
            <li className="sb-grid-upload">{upload}</li>
          </ul>
          <p className="sb-empty-sub sb-custom-about">Scenes you upload, keep from games or get from other players stay here, in this browser.</p>
        </>
      ) : query.trim() ? (
        <SceneGrid empty="No scenes match." onClear={() => setQuery("")}>
          {shown.map(tile)}
        </SceneGrid>
      ) : (
        <ul className="sb-grid" aria-label="Your custom scenes">
          <li className="sb-grid-upload">{upload}</li>
          {shown.map(tile)}
        </ul>
      )}
    </div>
  )
}

/** How much the browser says the site may still store; read again as the library changes. */
function useStorageLeft(changes: number): number | null {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    let current = true
    void storageLeft().then((n) => current && setLeft(n))
    return () => {
      current = false
    }
  }, [changes])
  return left
}
