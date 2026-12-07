import type { KeptDub } from "@dubbltake/shared"
import { sceneSource } from "../screens/scene-source"
import { DownloadDub } from "./DownloadDub"

export interface DubListProps {
  /** ClientView.dubs: this game's rounds, or the last game's in the lobby. */
  dubs: readonly KeptDub[]
  getTake: (sha256: string) => Uint8Array | undefined
}

/** One row per round: its number and scene, with its Download button. Final results, the lobby shelf and Disconnected all list dubs this way. */
export function DubList({ dubs, getTake }: DubListProps) {
  return (
    <div className="dl-list">
      {dubs.map((dub) => {
        const source = sceneSource(dub.scene.title, dub.pkg?.manifest.rights?.title)
        const title = (
          <span className="dl-item-title">
            <span className="dl-item-round">
              Round {dub.roundNumber}
              {source && <span className="dl-item-source"> · {source}</span>}
            </span>
            {dub.scene.title}
          </span>
        )
        return (
          <div key={dub.key} className="dl-item">
            {dub.pkg ? (
              <DownloadDub dub={dub} scene={dub.pkg} getTake={getTake} compact label={title} />
            ) : (
              <>
                {title}
                <span className="dl-note">This scene isn&apos;t on this computer.</span>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
