import { useEffect, useState, type ReactNode } from "react"
import type { KeptDub } from "@dubbltake/shared"
import { DubDownloads } from "./dub-downloads"
import { DubDownloadsContext } from "./dub-downloads-context"

export interface DubDownloadsProviderProps {
  /** The room session (this tab's GameClient). A new one, or none, stops and lets go of every video. */
  session: object | null
  /** The dubs listed now (ClientView.dubs). Videos of others are let go once they're done. */
  dubs: readonly KeptDub[]
  children: ReactNode
}

/**
 * One store of dub videos for everything below it, so a video keeps going
 * as the screens change (Final results, the lobby, Disconnected).
 */
export function DubDownloadsProvider({ session, dubs, children }: DubDownloadsProviderProps) {
  const [store] = useState(() => new DubDownloads())
  useEffect(() => () => store.clear(), [store, session])
  useEffect(() => store.keepOnly(new Set(dubs.map((d) => d.key))), [store, dubs])
  return <DubDownloadsContext.Provider value={store}>{children}</DubDownloadsContext.Provider>
}
