/**
 * The first-visit tutorial: its pages in order, where Skip goes, and what the
 * browser remembers about it. Kept apart from the React screen so the rules can
 * be tested on their own.
 */

/** The pages: getting a room and scenes, the game's loop, then the privacy notice last. */
export const TUTORIAL_PAGES = ["host", "join", "scenes", "play", "dub", "reveal", "privacy"] as const
export type TutorialPage = (typeof TUTORIAL_PAGES)[number]

export const PRIVACY_PAGE = TUTORIAL_PAGES.indexOf("privacy")

/**
 * Where Skip goes from a page. Everyone reads the privacy notice once, so
 * until it's accepted Skip jumps to it rather than leaving. After that, Skip
 * ends the tutorial. Returns the page to show, or "done".
 */
export function skipTarget(page: number, privacyAccepted: boolean): number | "done" {
  return !privacyAccepted && page < PRIVACY_PAGE ? PRIVACY_PAGE : "done"
}

/** Whether a page offers Skip. The privacy notice can't be skipped until it's been accepted once. */
export function canSkip(page: number, privacyAccepted: boolean): boolean {
  return privacyAccepted || page !== PRIVACY_PAGE
}

/**
 * Whether the tutorial opens by itself: until this browser has been through
 * it once. That includes players who only saw the old stand-alone privacy
 * notice, so returning players get the tutorial (and mic setup) once too.
 */
export function opensByItself(seen: { tutorial: boolean }): boolean {
  return !seen.tutorial
}

const TUTORIAL_KEY = "dubbltake.tutorial-seen"
/** The privacy notice's own key, from before it moved into the tutorial, so returning players aren't asked again. */
const PRIVACY_KEY = "dubbltake.privacy-notice-seen"

/** Whether this browser has been through the tutorial. Without storage, it's never been. */
export function hasSeenTutorial(): boolean {
  return readFlag(TUTORIAL_KEY)
}

export function rememberTutorial(): void {
  writeFlag(TUTORIAL_KEY)
}

/** Whether this browser has accepted the privacy notice. Without storage, it shows every visit. */
export function hasAcceptedPrivacy(): boolean {
  return readFlag(PRIVACY_KEY)
}

export function rememberPrivacy(): void {
  writeFlag(PRIVACY_KEY)
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, "1")
  } catch {
    // Shown again next time, which is fine.
  }
}
