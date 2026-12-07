import { describe, expect, it } from "vitest"
import { oneLine, typingText } from "./text"

describe("oneLine", () => {
  it("trims and collapses spaces", () => {
    expect(oneLine("  Captain   Mara  ", 40)).toBe("Captain Mara")
  })

  it("turns line breaks, tabs and control characters into spaces", () => {
    expect(oneLine("Ahoy!\nAhoy!\r\n\tAhoy!\u0000", 40)).toBe("Ahoy! Ahoy! Ahoy!")
    expect(oneLine("a\u2028b", 40)).toBe("a b")
  })

  it("drops invisible and direction-flipping characters but keeps emoji joins", () => {
    expect(oneLine("\u202eevil\u200b name\ufeff", 40)).toBe("evil name")
    expect(oneLine("👨‍👩‍👧 fam", 40)).toBe("👨‍👩‍👧 fam")
  })

  it("cuts to the limit without splitting an emoji, and trims what's left", () => {
    expect(oneLine("abcdef", 3)).toBe("abc")
    expect(oneLine("ab 😀😀", 4)).toBe("ab 😀")
    expect(oneLine("abc def", 4)).toBe("abc")
  })

  it("can end up empty", () => {
    expect(oneLine(" \n\u200b ", 10)).toBe("")
  })
})

describe("typingText", () => {
  it("keeps one trailing space while typing, drops leading ones", () => {
    expect(typingText("  Sir  ", 40)).toBe("Sir ")
    expect(typingText("pasted\nline", 40)).toBe("pasted line")
    expect(typingText("abcdef", 4)).toBe("abcd")
  })
})
