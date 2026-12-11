import { describe, expect, it } from "vitest"
import { isPlainSpace, isTyping } from "./space-to-play"

describe("isTyping", () => {
  it("is typing in text fields, text areas and editable text", () => {
    expect(isTyping({ tagName: "INPUT", type: "text" })).toBe(true)
    expect(isTyping({ tagName: "INPUT", type: "url" })).toBe(true)
    expect(isTyping({ tagName: "INPUT" })).toBe(true)
    expect(isTyping({ tagName: "TEXTAREA" })).toBe(true)
    expect(isTyping({ tagName: "DIV", isContentEditable: true })).toBe(true)
  })

  it("isn't typing on buttons, checkboxes, sliders and the rest of the page", () => {
    expect(isTyping({ tagName: "BUTTON" })).toBe(false)
    expect(isTyping({ tagName: "INPUT", type: "checkbox" })).toBe(false)
    expect(isTyping({ tagName: "INPUT", type: "range" })).toBe(false)
    expect(isTyping({ tagName: "DIV", isContentEditable: false })).toBe(false)
  })
})

describe("isPlainSpace", () => {
  const key = (k: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey", boolean>> = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...mods })

  it("is Space alone", () => {
    expect(isPlainSpace(key(" "))).toBe(true)
    expect(isPlainSpace(key("Enter"))).toBe(false)
  })

  it("leaves Space with a modifier to the system and browser", () => {
    expect(isPlainSpace(key(" ", { metaKey: true }))).toBe(false)
    expect(isPlainSpace(key(" ", { ctrlKey: true }))).toBe(false)
    expect(isPlainSpace(key(" ", { altKey: true }))).toBe(false)
  })
})
