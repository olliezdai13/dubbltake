import { AnimatePresence, motion } from "motion/react"
import type { AvatarSpec } from "@dubbltake/shared"
import type { ReactNode } from "react"
import { composeAvatar } from "../avatars/registry"
import { CHIP_SPRING } from "./springs"

/** Background colours avatars cycle through, picked by a stable hash of the player id so each player keeps theirs. */
const AVATAR_COLORS = ["var(--c-butter)", "var(--c-mint)", "#ff8fa3", "#8ecdf8", "#c9a7ff", "#ffb470"]

export function avatarColor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

export interface AvatarProps {
  /** Six part ids. Unknown ids are drawn as the default part. */
  avatar: AvatarSpec
  /** Usually the player id. Currently unused: avatars have no background tile to colour. */
  seed?: string
  size?: "sm" | "md" | "lg" | "xl"
  /** Small badge on the bottom right, e.g. a check when they've voted or a download percent. */
  status?: ReactNode
  /**
   * The emoji they last reacted with. Pops in over the top right corner;
   * change `reactionKey` to pop it again for the same emoji.
   */
  reaction?: string | null
  reactionKey?: string | number
  /** Greyed out, for a dropped player. */
  dimmed?: boolean
}

/**
 * A head avatar, drawn straight on whatever it sits on, with no tile behind it.
 * The face never animates; only the badges around it do.
 */
export function Avatar({ avatar, size = "md", status, reaction, reactionKey, dimmed }: AvatarProps) {
  return (
    <span className={`dt-avatar dt-avatar--${size}${dimmed ? " is-dimmed" : ""}`}>
      {/* Markup built only from our bundled part files, by validated id (avatars/registry.ts). */}
      <span className="dt-avatar-art" dangerouslySetInnerHTML={{ __html: composeAvatar(avatar) }} />
      {status !== undefined && status !== null && <span className="dt-avatar-status">{status}</span>}
      <AnimatePresence>
        {reaction && (
          <motion.span
            key={reactionKey ?? reaction}
            className="dt-avatar-reaction"
            initial={{ scale: 0, rotate: -30, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={CHIP_SPRING}
          >
            {reaction}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
