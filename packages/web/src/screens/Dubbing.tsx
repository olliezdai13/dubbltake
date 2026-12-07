import { linesOf } from "@dubbltake/shared"
import { SceneVideo, useRound } from "../room/round"
import { DubbingDesk } from "./DubbingDesk"
import type { ScreenProps } from "./screen-props"
import "./dubbing.css"

/**
 * Dubbing: a cast player records their lines, in the dark studio. The frame
 * keeps this mounted while its player is in the waiting room
 * (room/PhaseScreen.tsx); `done` hides it meanwhile. The desk always sits at
 * the same place in the tree, so it never remounts.
 */
export function Dubbing({ client, state, ownId, scene, hostNow, submit }: ScreenProps) {
  const { media, tools, error } = useRound()
  const lines = scene && ownId ? linesOf(scene.manifest.clips, state.cast, ownId) : []
  const done = ownId !== null && (state.dubbing?.done.includes(ownId) ?? false)

  return (
    <div className="dt-dub" hidden={done}>
      {!scene && <StudioNotice text="Getting the scene from the host..." />}
      {error && <StudioNotice text={`Couldn't open the scene: ${error}`} alert />}
      {scene && !media && !error && <StudioNotice text="Setting up the studio..." />}
      {media && ownId && scene && (
        <DubbingDesk
          media={media}
          tools={tools}
          video={<SceneVideo className="dt-desk-video-slot" />}
          roles={scene.manifest.roles}
          lines={lines}
          ownId={ownId}
          dubs={state.dubs}
          client={client}
          startsAt={state.phaseTiming.startsAt}
          endsAt={state.phaseTiming.endsAt ?? 0}
          hostNow={hostNow}
          done={done}
          onDone={() => submit({ type: "SET_DONE_DUBBING" })}
        />
      )}
    </div>
  )
}

function StudioNotice({ text, alert = false }: { text: string; alert?: boolean }) {
  return (
    <p className="dt-dub-notice" role={alert ? "alert" : "status"}>
      {text}
    </p>
  )
}
