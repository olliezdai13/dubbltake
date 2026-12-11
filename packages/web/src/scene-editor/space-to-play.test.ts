import { describe, expect, it } from "vitest"
import { dropsFocusOnKey, isPlainSpace, isTyping } from "./space-to-play"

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

describe("dropsFocusOnKey", () => {
  it("takes focus off a control the pointer focused, so no focus ring appears", () => {
    expect(dropsFocusOnKey(true, { tagName: "BUTTON" })).toBe(true)
    expect(dropsFocusOnKey(true, { tagName: "INPUT", type: "checkbox" })).toBe(true)
  })

  it("leaves focus reached with Tab, text fields and the page alone", () => {
    expect(dropsFocusOnKey(false, { tagName: "BUTTON" })).toBe(false)
    expect(dropsFocusOnKey(true, { tagName: "INPUT", type: "text" })).toBe(false)
    expect(dropsFocusOnKey(true, { tagName: "BODY" })).toBe(false)
  })
})
