import { DUBBL_EXTENSION } from "@dubbltake/shared"
import { SCENE_FILE_ACCEPT } from "../../library/import-files"
import { LobbyIcon } from "./lobby-icons"
import "./scene-upload.css"

/**
 * Adding your own scenes: a dashed [+] slot in with the scenes, saying what it
 * takes:.dubbl files from the scene editor (a.zip of them works too). It's the
 * first card on Your custom scenes, the same size as a scene's picture on every
 * screen. Clicking it picks files; dropping files anywhere on the dialog works
 * too, which the dialog handles.
 */
export function SceneUpload({ onFiles, busy = false, layout = "tile" }: { onFiles: (files: File[]) => void; busy?: boolean; layout?: "tile" | "bar" }) {
  return (
    <label className={`su su--${layout}${busy ? " is-busy" : ""}`}>
      <input
        className="su-input"
        type="file"
        accept={SCENE_FILE_ACCEPT}
        multiple
        disabled={busy}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])])
          e.target.value = ""
        }}
      />
      <span className="su-icon" aria-hidden="true">
        <LobbyIcon name="upload" size={24} />
      </span>
      <span className="su-text">
        <span className="su-title">{busy ? "Uploading..." : "Upload a custom scene"}</span>
        <span className="su-hint">
          <strong>{DUBBL_EXTENSION}</strong> files from the scene editor
        </span>
      </span>
    </label>
  )
}
