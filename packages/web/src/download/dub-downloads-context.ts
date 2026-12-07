import { createContext, useCallback, useContext, useSyncExternalStore } from "react"
import type { DubDownloads, DubJob } from "./dub-downloads"

/** This player's dub videos, for every screen in the room (DubDownloadsProvider). */
export const DubDownloadsContext = createContext<DubDownloads | null>(null)

export function useDubDownloads(): DubDownloads {
  const store = useContext(DubDownloadsContext)
  if (!store) throw new Error("useDubDownloads needs a DubDownloadsProvider above it.")
  return store
}

/** Where one dub's video is at, re-rendering as it changes. */
export function useDubJob(key: string): DubJob | null {
  const store = useDubDownloads()
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store])
  return useSyncExternalStore(subscribe, () => store.get(key))
}
