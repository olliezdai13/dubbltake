/**
 * How an export is going, as a chip that pops up at the bottom of the
 * screen, clear of the scene's name and the buttons. Progress shows while
 * it works; "Saved" goes away by itself; a failure stays until closed.
 */

import { useEffect } from "react"
import { Icon, IconButton } from "../ui"

export interface ExportStatus {
  kind: "working" | "saved" | "failed"
  text: string
}

/** How long "Saved" stays up. */
const SAVED_MS = 4000

export function ExportToast({ status, onDismiss }: { status: ExportStatus | null; onDismiss: () => void }) {
  const kind = status?.kind
  useEffect(() => {
    if (kind !== "saved") return
    const t = window.setTimeout(onDismiss, SAVED_MS)
    return () => window.clearTimeout(t)
  }, [kind, status?.text, onDismiss])

  if (!status) return null
  return (
    <div className={`ed-toast is-${status.kind}`} role={status.kind === "failed" ? "alert" : "status"}>
      {status.kind === "working" && <span className="ed-toast-dot" aria-hidden="true" />}
      {status.kind === "saved" && <Icon name="check" size={18} />}
      <span className="ed-toast-text">{status.text}</span>
      {status.kind !== "working" && <IconButton icon="close" label="Dismiss" size="sm" onClick={onDismiss} />}
    </div>
  )
}
