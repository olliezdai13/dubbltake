import { useState, type ReactNode } from "react"
import { AppFrame, Button, Card, Stage, Wordmark, frameLayout } from "../ui"
import "./landing.css"

interface DesktopOnlyProps {
  /** What the page is, for the message, e.g. "The scene editor". */
  what: string
  onBack: () => void
  /** The desktop page itself. */
  children: ReactNode
}

/**
 * Pages that need a computer, such as the scene editor. On a phone-sized window
 * they show a short note and a way back instead. Decided once, when the page
 * opens, so resizing a desktop window mid-edit never throws away the editor's
 * work.
 */
export function DesktopOnly({ what, onBack, children }: DesktopOnlyProps) {
  const [compact] = useState(() => frameLayout(window.innerWidth, window.innerHeight).compact)
  if (!compact) return <>{children}</>
  return (
    <AppFrame theme="bright" mainOnly pageScroll pageSize={{ width: 810 }}>
      <Stage screenKey="desktop-only" transition="none" enteredAt={0} hostNow={Date.now}>
        <div className="dt-landing">
          <header className="dt-landing-hero">
            <Wordmark size="md" />
          </header>
          <Card className="dt-landing-card dt-landing-notice">
            <h2 className="dt-display dt-ended-title">Laptop or desktop only</h2>
            <p>{what} needs a computer. Open dubbltake.io on a laptop or desktop to make scenes.</p>
            <Button variant="mint" size="lg" icon="previous" onClick={onBack}>
              Back to the game
            </Button>
          </Card>
        </div>
      </Stage>
    </AppFrame>
  )
}
