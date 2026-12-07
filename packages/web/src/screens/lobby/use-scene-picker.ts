import { useEffect, useState } from "react"
import { DUBBL_EXTENSION, type ScenePackage } from "@dubbltake/shared"
import { isSceneFile } from "../../library/import-files"
import { useLibraryUi } from "../../library/library-ui"
import { skippedNote } from "./lobby-model"

export interface ScenePicker {
  pickFiles: (files: readonly File[]) => Promise<void>
  loading: boolean
  error: string | null
  /** A passing note, e.g. that some scenes didn't fit in the game. */
  notice: string | null
}

/** How long the "left out" note stays up. */
const NOTICE_MS = 6000

/**
 * Scene files dropped on the lobby's scene list: every scene in them goes into
 * the library, and as many as `room` (the scene slots left under MAX_SCENES) go
 * into the game too, in the order picked. The rest stay in the library, with a
 * short note.
 */
export function useScenePicker(addToGame: (pkg: ScenePackage) => void, room: number): ScenePicker {
  const ui = useLibraryUi()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function pickFiles(files: readonly File[]) {
    const hub = ui?.hub
    if (!hub) return
    const scenes = files.filter(isSceneFile)
    if (scenes.length === 0) {
      if (files.length > 0) setError(`That isn't a ${DUBBL_EXTENSION} scene file.`)
      return
    }
    setError(null)
    setNotice(null)
    setLoading(true)
    let added = 0
    let skipped = 0
    try {
      // What went wrong reading them, the hub's note says under the list.
      await hub.importFiles(scenes, (pkg) => {
        if (added < room) {
          added += 1
          addToGame(pkg)
        } else skipped += 1
      })
      setNotice(skippedNote(skipped))
    } finally {
      setLoading(false)
    }
  }

  return { pickFiles, loading, error, notice }
}
