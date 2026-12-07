import { useEffect, useId, useRef, useState } from "react"
import type { KeptDub } from "@dubbltake/shared"
import { DubList } from "../../download/DubList"
import { Icon } from "../../ui"

export interface LastGameDubsProps {
  /** The last game's dubs (ClientView.dubs in the lobby). Nothing shows without any. */
  dubs: readonly KeptDub[]
  getTake: (sha256: string) => Uint8Array | undefined
}

/**
 * The last game's dubs, kept in the lobby until the next game starts: a chip in
 * the Start row, with how many there are, that opens the list. Videos keep
 * being made with it closed, as they belong to the room (DubDownloads), not to
 * this list. A click elsewhere or Escape closes it.
 */
export function LastGameDubs({ dubs, getTake }: LastGameDubsProps) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  if (dubs.length === 0) return null
  return (
    <div className="lb-dubs" ref={wrap}>
      <button
        type="button"
        className="dt-room-chip lb-dubs-chip"
        aria-expanded={open}
        aria-controls={listId}
        title="Download the dubs from the last game"
        onClick={() => setOpen(!open)}
      >
        <Icon name="download" size={16} />
        <span className="lb-dubs-label">Last game&apos;s dubs</span>
        <span className="lb-dubs-count" aria-label={`${dubs.length} dubs`}>
          {dubs.length}
        </span>
      </button>
      {open && (
        <div className="lb-dubs-pop" id={listId} role="dialog" aria-label="Last game's dubs">
          <p className="lb-dubs-note">Last game&apos;s dubs are kept until the next game starts.</p>
          <DubList dubs={dubs} getTake={getTake} />
        </div>
      )}
    </div>
  )
}
