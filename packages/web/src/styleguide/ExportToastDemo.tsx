import { useCallback, useState } from "react"
import { ExportToast, type ExportStatus } from "../scene-editor/ExportToast"
import { Button } from "../ui"
import "../scene-editor/editor.css"

const SAMPLES: ExportStatus[] = [
  { kind: "working", text: "Preparing the video... 42%" },
  { kind: "saved", text: "Saved The lighthouse keeper's last night on the rock before the storm.dubbl" },
  { kind: "failed", text: "Can't export: the browser ran out of memory while packing the video." },
]

/** The scene editor's export chip, popped up at the bottom of the screen in each state. */
export function ExportToastDemo() {
  const [status, setStatus] = useState<ExportStatus | null>(null)
  const dismiss = useCallback(() => setStatus(null), [])
  return (
    <div style={{ display: "flex", gap: 8 }}>
      {SAMPLES.map((s) => (
        <Button key={s.kind} variant="ghost" size="sm" onClick={() => setStatus(s)}>
          {s.kind[0].toUpperCase() + s.kind.slice(1)}
        </Button>
      ))}
      <ExportToast status={status} onDismiss={dismiss} />
    </div>
  )
}
