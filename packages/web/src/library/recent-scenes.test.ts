import { describe, expect, it } from "vitest"
import { playedLabel } from "./recent-scenes"

describe("playedLabel", () => {
  const now = new Date(2026, 11, 3, 15, 0).getTime()
  it("says today, yesterday, or how many days ago", () => {
    expect(playedLabel(new Date(2026, 11, 3, 9, 0).getTime(), now)).toBe("Played today")
    expect(playedLabel(new Date(2026, 11, 2, 22, 0).getTime(), now)).toBe("Played yesterday")
    expect(playedLabel(new Date(2026, 10, 29, 12, 0).getTime(), now)).toBe("Played 4 days ago")
  })
})
