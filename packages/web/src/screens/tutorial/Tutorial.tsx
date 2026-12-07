import type { AvatarSpec } from "@dubbltake/shared"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { Button, Card } from "../../ui"
import { TutorialArt } from "./TutorialArt"
import { canSkip, PRIVACY_PAGE, rememberPrivacy, rememberTutorial, skipTarget, TUTORIAL_PAGES, type TutorialPage } from "./tutorial-model"
import "./tutorial.css"

interface PageCopy {
  title: string
  body: ReactNode
}

const COPY: Record<TutorialPage, PageCopy> = {
  host: {
    title: "Host a lobby",
    body: <p>Make a lobby and you're the host. You pick the scenes and start the game.</p>,
  },
  join: {
    title: "Or join a friend's",
    body: <p>Ask the host for the room code and type it in.</p>,
  },
  scenes: {
    title: "Pick some scenes",
    body: <p>The host adds the clips you'll dub.</p>,
  },
  play: {
    title: "Play!",
    body: <p>Hit Start when everyone's in.</p>,
  },
  dub: {
    title: "Record your lines",
    body: <p>Put your own voice on your character's lines.</p>,
  },
  reveal: {
    title: "Watch it back",
    body: <p>Everyone's takes play together as one dub. Then vote for your favorite.</p>,
  },
  privacy: {
    title: "Safety first",
    body: (
      <p>
        Only play with people you know. Avoid starting games with strangers. The game connects players directly, so only share your room
        code with people you trust.
      </p>
    ),
  },
}

/**
 * Tutorial: a few short pages on getting into a room and the game's loop,
 * ending with the privacy notice. A first-time player gets it before the
 * landing page; the landing page's "Tutorial" opens it again. Skip goes to the
 * privacy notice until it's been accepted once, then out. Finishing or skipping
 * out remembers the tutorial as seen. Mic setup follows it, in its own prompt
 * (mic-setup/MicWizard.tsx).
 */
export function Tutorial({
  avatar,
  privacyAccepted: acceptedAtStart,
  onDone,
}: {
  avatar: AvatarSpec
  privacyAccepted: boolean
  onDone: () => void
}) {
  const [page, setPage] = useState(0)
  const [direction, setDirection] = useState(1)
  const [privacyAccepted, setPrivacyAccepted] = useState(acceptedAtStart)
  const reduceMotion = useReducedMotion()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const moved = useRef(false)
  const id = TUTORIAL_PAGES[page]
  const last = page === TUTORIAL_PAGES.length - 1
  const copy = COPY[id]

  const finish = () => {
    rememberTutorial()
    onDone()
  }
  const goTo = (next: number) => {
    moved.current = true
    setDirection(next > page ? 1 : -1)
    setPage(next)
  }
  const forward = () => {
    if (page === PRIVACY_PAGE && !privacyAccepted) {
      rememberPrivacy()
      setPrivacyAccepted(true)
    }
    if (last) finish()
    else goTo(page + 1)
  }
  const skip = () => {
    const target = skipTarget(page, privacyAccepted)
    if (target === "done") finish()
    else goTo(target)
  }

  // Focus moves into the dialog on open, and back where it was on close.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus({ preventScroll: true })
    return () => {
      if (before?.isConnected) before.focus()
    }
  }, [])

  // A new page moves focus to its heading, so a screen reader reads it out.
  useEffect(() => {
    if (moved.current) headingRef.current?.focus({ preventScroll: true })
  }, [page])

  // Arrow keys page through, except while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === "ArrowRight" && id !== "privacy") forward()
      if (e.key === "ArrowLeft" && page > 0) goTo(page - 1)
      if (e.key === "Escape" && canSkip(page, privacyAccepted)) skip()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const offset = reduceMotion ? 0 : 40

  return (
    // A dialog over the landing page, after it in the page (the page's one h1 is the landing's).
    <div className="tt-backdrop">
      <div className="tt" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} tabIndex={-1}>
        <header className="tt-header">
          <h2 className="dt-display tt-header-title" id={titleId}>
            Tutorial
          </h2>
        </header>
        <Card className="tt-card">
          <div className="tt-top">
            <ol className="tt-dots" aria-label={`Page ${page + 1} of ${TUTORIAL_PAGES.length}`}>
              {TUTORIAL_PAGES.map((p, i) => (
                <li key={p} className={`tt-dot${i === page ? " is-now" : i < page ? " is-done" : ""}`} />
              ))}
            </ol>
            {canSkip(page, privacyAccepted) && (
              <Button variant="ghost" size="sm" onClick={skip}>
                Skip
              </Button>
            )}
          </div>

          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={id}
              className="tt-page"
              custom={direction}
              initial={{ opacity: 0, x: direction * offset }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -direction * offset }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              <TutorialArt page={id} you={avatar} />
              <h3 className="dt-display tt-title" ref={headingRef} tabIndex={-1}>
                {copy.title}
              </h3>
              <div className="tt-body">{copy.body}</div>
            </motion.div>
          </AnimatePresence>

          <div className="tt-nav">
            {page > 0 ? (
              <Button variant="ghost" icon="previous" onClick={() => goTo(page - 1)}>
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button variant="mint" size="lg" icon={last ? "check" : "next"} onClick={forward}>
              {last ? "Got it" : "Next"}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  )
}
