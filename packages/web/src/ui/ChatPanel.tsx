import type { AvatarSpec } from "@dubbltake/shared"
import { motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { Avatar } from "./Avatar"
import { IconButton } from "./Button"
import { Panel } from "./Card"
import { CHIP_SPRING } from "./springs"

export interface ChatPanelMessage {
  id: number | string
  senderId: string
  senderName: string
  senderAvatar?: AvatarSpec
  text: string
}

export interface ChatPanelProps {
  messages: readonly ChatPanelMessage[]
  onSend: (text: string) => void
  ownId?: string | null
  maxLength?: number
}

/** The chat column: always available on every in-room screen. */
export function ChatPanel({ messages, onSend, ownId, maxLength = 500 }: ChatPanelProps) {
  const [draft, setDraft] = useState("")
  const list = useRef<HTMLOListElement>(null)
  // The messages already here on mount don't animate in, only ones that arrive
  // after. The panel stays mounted while collapsed, so re-opening it doesn't either.
  const [history] = useState(() => new Set(messages.map((m) => m.id)))
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    onSend(text)
    setDraft("")
  }

  return (
    <Panel title="Chat" className="dt-chat">
      <ol className="dt-chat-list" ref={list}>
        {messages.length === 0 && <li className="dt-chat-empty">Say hi 👋</li>}
        {messages.map((m, i) => {
          const own = m.senderId === ownId
          const grouped = i > 0 && messages[i - 1].senderId === m.senderId
          return (
            <motion.li
              key={m.id}
              className={`dt-chat-msg${own ? " is-own" : ""}${grouped ? " is-grouped" : ""}`}
              initial={reduceMotion || history.has(m.id) ? false : { opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={CHIP_SPRING}
            >
              {!grouped && (
                <span className="dt-chat-sender">
                  {m.senderAvatar && <Avatar avatar={m.senderAvatar} seed={m.senderId} size="sm" />}
                  {m.senderName}
                </span>
              )}
              <span className="dt-chat-bubble">{m.text}</span>
            </motion.li>
          )
        })}
      </ol>
      <form className="dt-chat-form" onSubmit={submit}>
        <input
          className="dt-input"
          type="text"
          placeholder="Say something"
          value={draft}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value)}
        />
        <IconButton icon="send" label="Send" variant="mint" size="sm" type="submit" disabled={!draft.trim()} clickSound={false} />
      </form>
    </Panel>
  )
}
