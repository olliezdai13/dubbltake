import { describe, expect, it } from "vitest"
import { canSkip, opensByItself, PRIVACY_PAGE, skipTarget, TUTORIAL_PAGES } from "./tutorial-model"

describe("tutorial model", () => {
  it("ends with the privacy notice", () => {
    expect(TUTORIAL_PAGES.at(-1)).toBe("privacy")
  })

  it("skips to the privacy notice until it's been accepted", () => {
    expect(skipTarget(0, false)).toBe(PRIVACY_PAGE)
    expect(skipTarget(PRIVACY_PAGE - 1, false)).toBe(PRIVACY_PAGE)
    expect(skipTarget(0, true)).toBe("done")
    expect(skipTarget(PRIVACY_PAGE, true)).toBe("done")
  })

  it("can't skip the privacy notice the first time", () => {
    expect(canSkip(PRIVACY_PAGE, false)).toBe(false)
    expect(canSkip(PRIVACY_PAGE, true)).toBe(true)
    expect(canSkip(0, false)).toBe(true)
  })

  it("opens by itself until it has been seen once", () => {
    expect(opensByItself({ tutorial: false })).toBe(true)
    expect(opensByItself({ tutorial: true })).toBe(false)
  })
})
