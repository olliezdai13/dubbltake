/**
 * Every sound the game makes, by name. A slot plays public/sfx/<slot>.mp3
 * (or .ogg) when that file exists, and a synthesized placeholder otherwise.
 */
export const SFX_SLOTS = [
  "join",
  "click",
  "clack",
  "vote-land",
  "score-tick",
  "countdown-tick",
  "projector-rattle",
  "curtain",
  "drumroll",
  "fanfare",
  "whoosh",
] as const

export type SfxSlot = (typeof SFX_SLOTS)[number]

/**
 * Per-slot loudness, as a gain on top of the player's volume. 1 is as
 * recorded. It applies to real files and placeholders alike, so a
 * dropped-in file is balanced the same way. About +5 dB for the moments
 * players should feel: the drumroll and the film-leader countdown.
 */
export const SFX_GAIN: Partial<Record<SfxSlot, number>> = {
  drumroll: 1.8,
  "countdown-tick": 1.8,
  "projector-rattle": 1.8,
}

/** The gain a slot plays at: its SFX_GAIN times the caller's own scale. */
export function slotGain(slot: SfxSlot, scale = 1): number {
  return (SFX_GAIN[slot] ?? 1) * scale
}

/** What each slot is for, shown on #styleguide and in public/sfx/README.md. */
export const SFX_DESCRIPTIONS: Record<SfxSlot, string> = {
  join: "A player joins the room",
  click: "Button presses",
  clack: "Lobby settings toggles and scene actions: a dry studio switch",
  "vote-land": "A vote lands on a card",
  "score-tick": "Each step of a score counting up",
  "countdown-tick": "Each number of the film-leader countdown",
  "projector-rattle": "Under the film-leader countdown",
  curtain: "Curtains closing or opening",
  drumroll: "Before the winner is revealed",
  fanfare: "The winner pops up",
  whoosh: "Screen swaps, wipes and splash cards",
}
