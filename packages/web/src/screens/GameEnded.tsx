import type { ReactNode } from "react"
import { AppFrame, Button, Card, Stage, Wordmark } from "../ui"
import "./landing.css"

interface GameEndedProps {
  /** The host closed the room on purpose, so the game is over and there's nothing to re-join. */
  hostLeft: boolean
  onRejoin: () => void
  onBack: () => void
  /** The game's dubs to download (DubList), made from the takes this player already has, if there are any. */
  download?: ReactNode
}

/**
 * Game ended: shown to a client whose connection to the host dropped. If it was
 * their own connection and the room is still open, they can re-join as
 * themselves; if the host left, the game is over. Either way they can still
 * keep the dubs, from what already reached them.
 */
export function GameEnded({ hostLeft, onRejoin, onBack, download }: GameEndedProps) {
  return (
    <AppFrame theme="bright" mainOnly>
      <Stage screenKey="ended" transition="none" enteredAt={0} hostNow={Date.now}>
        <div className="dt-landing">
          <header className="dt-landing-hero">
            <Wordmark size="md" />
          </header>
          <Card className="dt-landing-card">
            {hostLeft ? (
              <>
                <h2 className="dt-display dt-ended-title">Game over</h2>
                <p>The host left, so the room is closed. Thanks for playing!</p>
              </>
            ) : (
              <>
                <h2 className="dt-display dt-ended-title">Disconnected</h2>
                <p>Lost the connection to the host. If the room is still open, you can re-join and carry on where you left off.</p>
              </>
            )}
            <div className="dt-landing-actions">
              {!hostLeft && (
                <Button variant="mint" onClick={onRejoin}>
                  Re-join
                </Button>
              )}
              <Button variant={hostLeft ? "mint" : "ghost"} onClick={onBack}>
                Back to start
              </Button>
            </div>
            {download && (
              <>
                <p>You can still download the dubs, made from the takes that reached you.</p>
                {download}
              </>
            )}
          </Card>
        </div>
      </Stage>
    </AppFrame>
  )
}
