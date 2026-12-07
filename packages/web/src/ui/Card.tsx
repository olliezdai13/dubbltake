import { useState, type HTMLAttributes, type ReactNode } from "react"
import { playSfx } from "../sfx/sfx"
import { Icon } from "./icons"
import { TICKET_ASPECT, TICKET_STUB_FRACTION, TicketArt } from "./TicketArt"

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** "paper" is white with ink text, for anything with body copy; "raised" follows the theme's surface (Slate on dark screens). */
  tone?: "paper" | "raised" | "mint" | "butter" | "red"
  /** Lifts and outlines in mint, e.g. the card a player picked. */
  selected?: boolean
  interactive?: boolean
  children?: ReactNode
}

export function Card({ tone = "paper", selected, interactive, className, children, ...rest }: CardProps) {
  const classes = ["dt-card", `dt-card--${tone}`, selected && "is-selected", interactive && "is-interactive", className]
  return (
    <div className={classes.filter(Boolean).join(" ")} {...rest}>
      {children}
    </div>
  )
}

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode
  /** Right side of the title row. */
  actions?: ReactNode
  children?: ReactNode
}

/** A side-panel container. Follows the theme, so it dims on dark screens. */
export function Panel({ title, actions, className, children, ...rest }: PanelProps) {
  return (
    <section className={["dt-panel", className].filter(Boolean).join(" ")} {...rest}>
      {(title || actions) && (
        <header className="dt-panel-head">
          {title && <h3 className="dt-panel-title">{title}</h3>}
          {actions}
        </header>
      )}
      <div className="dt-panel-body">{children}</div>
    </section>
  )
}

export interface TicketStubProps {
  /** Null while the room is being created. */
  code: string | null
  label?: string
}

/** Copies the room code, with a short "copied" state for the button. */
function useCopyCode(code: string | null): [boolean, () => void] {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    if (!code) return
    playSfx("click")
    void navigator.clipboard?.writeText(code).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1400)
      },
      () => {},
    )
  }
  return [copied, copy]
}

/** The room code as a cinema ticket stub. Click to copy. */
export function TicketStub({ code, label = "Room Code" }: TicketStubProps) {
  const [copied, copy] = useCopyCode(code)
  return (
    <button
      type="button"
      className="dt-ticket"
      style={{ aspectRatio: TICKET_ASPECT, ["--stub" as string]: `${TICKET_STUB_FRACTION * 100}%` }}
      onClick={copy}
      disabled={!code}
      title={code ? "Copy room code" : undefined}
    >
      <TicketArt />
      <span className="dt-ticket-main">
        <span className="dt-ticket-label">{label}</span>
        <span className="dt-ticket-code">{code ?? "....."}</span>
      </span>
      <span className="dt-ticket-stub" aria-hidden="true">
        {copied ? <Icon name="check" size={20} /> : <Icon name="copy" size={20} />}
      </span>
      <span className="dt-ticket-copied" aria-live="polite">
        {copied ? "Copied!" : ""}
      </span>
    </button>
  )
}

/**
 * A compact copy of the room code for the main area's top-right corner,
 * shown while the players panel (and its ticket stub) is collapsed, so the
 * code is never hidden behind a button. Click to copy.
 */
export function RoomCodeChip({ code }: { code: string | null }) {
  const [copied, copy] = useCopyCode(code)
  return (
    <button
      type="button"
      className="dt-room-chip"
      onClick={copy}
      disabled={!code}
      title={code ? "Copy room code" : undefined}
      aria-label={copied ? "Copied room code" : `Room code ${code ?? ""}, copy`}
    >
      <span className="dt-room-chip-label" aria-live="polite">
        {copied ? "Copied!" : "Room Code"}
      </span>
      <span className="dt-room-chip-code">{code ?? "....."}</span>
      <Icon name={copied ? "check" : "copy"} size={16} />
    </button>
  )
}
