/**
 * Shared motion settings, so the kit moves with one feel. Snappy with only a
 * hint of overshoot.
 */

/** Avatars and small chips landing: votes, reaction badges, player rows. */
export const CHIP_SPRING = { type: "spring", stiffness: 700, damping: 42 } as const

/** Bigger things popping in: splash cards, numbers. A touch more give. */
export const POP_SPRING = { type: "spring", stiffness: 520, damping: 22 } as const

/** A collapsed side panel popping out over the stage. Quick, barely any overshoot. */
export const PANEL_SPRING = { type: "spring", stiffness: 640, damping: 38 } as const
