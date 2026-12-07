import { Button } from "../../ui"
import { LobbyIcon } from "./lobby-icons"
import type { ScenePicker } from "./use-scene-picker"

/**
 * The scene list before any scene is picked. The host gets a big
 * "Add a scene" button that opens the Scene Browser, like "+ Add scene";
 * everyone else sees that the host is still picking, and can open the
 * Scene library to vote for scenes they'd like.
 */
export function EmptyScenes({ picker, hostName, onAdd, onVote }: { picker: ScenePicker | null; hostName: string; onAdd?: () => void; onVote?: () => void }) {
  return (
    <div className={`lb-empty${picker ? " is-host" : ""}`}>
      <span className="lb-empty-art" aria-hidden="true">
        🎬
      </span>
      <p className="lb-empty-title">No scenes added.</p>
      {picker && onAdd ? (
        <HostAdd picker={picker} onAdd={onAdd} />
      ) : (
        <p className="lb-empty-sub lb-empty-wait">
          <span className="lb-waiting-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          {hostName} is picking scenes
        </p>
      )}
      {!picker && onVote && (
        <Button variant="butter" className="lb-empty-vote" onClick={onVote}>
          Vote for scenes
        </Button>
      )}
    </div>
  )
}

function HostAdd({ picker, onAdd }: { picker: ScenePicker; onAdd: () => void }) {
  return (
    <div className="lb-empty-add">
      {picker.loading ? (
        <p className="lb-empty-busy" role="status">
          Opening...
        </p>
      ) : (
        <Button size="lg" variant="mint" className="lb-empty-btn" onClick={onAdd}>
          <LobbyIcon name="plus" size={26} />
          Add a scene
        </Button>
      )}
    </div>
  )
}
