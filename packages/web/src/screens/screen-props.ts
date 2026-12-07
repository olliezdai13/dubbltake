import type { GameClient, GameState, Intent, PeerId, ScenePackage } from "@dubbltake/shared"

/**
 * What every in-room screen gets. Each phase has one screen (screens/),
 * shown in the main area of the shared frame (room/GameRoom.tsx). The
 * frame owns the player list, chat and settings cog, and round resources
 * (the decoded scene, its video, the reveal) come from useRound()
 * (room/round.tsx).
 */
export interface ScreenProps {
  client: GameClient
  state: GameState
  ownId: PeerId | null
  /** The round's scene, once this browser has it. Null in the lobby, or while a player who re-joined is still fetching it. */
  scene: ScenePackage | null
  /** Every chosen scene this browser has, by scene hash. */
  scenes: ReadonlyMap<string, ScenePackage>
  /** The host's clock, which every time in the state is on. */
  hostNow: () => number
  submit: (intent: Intent) => void
}
