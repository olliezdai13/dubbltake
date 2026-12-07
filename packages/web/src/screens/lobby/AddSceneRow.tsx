import { playSfx } from "../../sfx/sfx"
import type { ScenePicker } from "./use-scene-picker"

/**
 * The host's "+ Add scene" row at the foot of the scene list. It opens the
 * Scene Browser, where every scene is, uploads included.
 */
export function AddSceneRow({ picker, onAdd }: { picker: ScenePicker; onAdd: () => void }) {
  return (
    <li className="lb-add">
      {picker.loading ? (
        <div className="lb-add-box lb-add-busy" role="status">
          Opening...
        </div>
      ) : (
        <button
          type="button"
          className="lb-add-box lb-add-btn"
          onClick={() => {
            playSfx("clack")
            onAdd()
          }}
        >
          <span className="lb-add-plus" aria-hidden="true">
            +
          </span>
          Add scene
        </button>
      )}
    </li>
  )
}

/**
 * A player's "Vote for scenes" row at the foot of the scene list, where the
 * host has "+ Add scene": it opens the Scene library, where they vote for
 * the scenes they'd like (scene-votes.ts), with how many votes they have left.
 */
export function VoteSceneRow({ left, onOpen }: { left: number; onOpen: () => void }) {
  return (
    <li className="lb-add">
      <button
        type="button"
        className="lb-add-box lb-add-btn lb-vote-row"
        onClick={() => {
          playSfx("clack")
          onOpen()
        }}
      >
        Vote for scenes
        <span className="lb-vote-left">{left === 0 ? "No votes left" : left === 1 ? "1 vote left" : `${left} votes left`}</span>
      </button>
    </li>
  )
}
