import { LayoutGroup, motion } from "motion/react"
import type { AvatarSpec } from "@dubbltake/shared"
import type { ReactNode } from "react"
import { Avatar } from "./Avatar"
import { Icon } from "./icons"
import { CHIP_SPRING } from "./springs"

export interface PlayerRowProps {
  id: string
  name: string
  avatar: AvatarSpec
  isHost?: boolean
  /** This browser's own player. */
  isYou?: boolean
  connected?: boolean
  /** Phase-specific status on the right of the row: "Voted", a download percent, a check... */
  status?: ReactNode
  /** Small badge on the avatar. */
  badge?: ReactNode
  /** Their latest reaction, shown on the avatar. */
  reaction?: string | null
  reactionKey?: string | number
}

export function PlayerRow({ id, name, avatar, isHost, isYou, connected = true, status, badge, reaction, reactionKey }: PlayerRowProps) {
  return (
    <div className={`dt-player-row${connected ? "" : " is-away"}${isYou ? " is-you" : ""}`}>
      <Avatar avatar={avatar} seed={id} size="md" status={badge} reaction={reaction} reactionKey={reactionKey} dimmed={!connected} />
      <span className="dt-player-name">
        <span className="dt-player-name-text">
          {name}
          {isYou && <span className="dt-player-you"> (you)</span>}
        </span>
        {(isHost || !connected) && (
          <span className="dt-player-tags">
            {isHost && (
              <span className="dt-tag dt-tag--host" title="Host">
                <Icon name="crown" size={14} /> Host
              </span>
            )}
            {!connected && <span className="dt-tag dt-tag--away">Disconnected</span>}
          </span>
        )}
      </span>
      {status !== undefined && <span className="dt-player-status">{status}</span>}
    </div>
  )
}

export interface PlayerListProps {
  players: PlayerRowProps[]
}

/** Rows animate into place when players join, leave or reorder. */
export function PlayerList({ players }: PlayerListProps) {
  return (
    <LayoutGroup>
      <ul className="dt-player-list">
        {players.map((p) => (
          <motion.li
            key={p.id}
            layout
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={CHIP_SPRING}
          >
            <PlayerRow {...p} />
          </motion.li>
        ))}
      </ul>
    </LayoutGroup>
  )
}
