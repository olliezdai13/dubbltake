import { isDubber } from "@dubbltake/shared"
import { Dubbing } from "../screens/Dubbing"
import { FinalResults } from "../screens/FinalResults"
import { Lobby, type LobbyProps } from "../screens/Lobby"
import { Reveal } from "../screens/Reveal"
import { RoleAssignment } from "../screens/RoleAssignment"
import { RoundResults } from "../screens/RoundResults"
import type { ScreenProps } from "../screens/screen-props"
import { Voting } from "../screens/Voting"
import { WaitingRoom } from "../screens/WaitingRoom"
import { WatchOriginal } from "../screens/WatchOriginal"

export type PhaseScreenProps = ScreenProps & Pick<LobbyProps, "onAddScene" | "onRetrySceneDownload" | "sceneBrowser" | "onLeave">

/** The screen for the phase in progress: one per phase. */
export function PhaseScreen(props: PhaseScreenProps) {
  const { state } = props
  switch (state.phase) {
    case "lobby":
      return <Lobby {...props} />
    case "watching":
      return state.watch && <WatchOriginal {...props} />
    case "role-selection":
      return <RoleAssignment {...props} />
    case "dubbing":
      return <DubbingPhase {...props} />
    case "reveal":
      return state.reveal && <Reveal {...props} />
    case "voting":
      return state.vote && <Voting {...props} />
    case "round-results":
      return state.rounds.length > 0 && <RoundResults {...props} />
    case "final-results":
      return state.final && <FinalResults {...props} />
  }
}

/**
 * Dubbers record at the desk, then wait in the waiting room; spectators
 * wait there from the start. The desk stays mounted while its player
 * waits, so their takes survive going back to their lines.
 */
function DubbingPhase(props: ScreenProps) {
  const { state, ownId } = props
  const dubber = ownId !== null && isDubber(state, ownId)
  const waiting = !dubber || (state.dubbing?.done.includes(ownId) ?? false)
  return (
    <>
      {dubber && <Dubbing {...props} />}
      {waiting && <WaitingRoom {...props} />}
    </>
  )
}
