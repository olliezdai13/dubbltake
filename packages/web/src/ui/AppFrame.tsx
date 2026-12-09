import { motion, useReducedMotion, type Variants } from "motion/react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type CSSProperties } from "react"
import { IconButton } from "./Button"
import { frameLayout, isSideways, unreadCount, unreadLabel, type ActivityKey, type FrameLayout } from "./frame-layout"
import type { IconName } from "./icons"
import { PANEL_SPRING, POP_SPRING } from "./springs"
import type { Theme } from "./transitions/Stage"

export type FrameSide = "left" | "right"

export interface AppFrameProps {
  /** The screen's theme. On dark screens the side panels dim. */
  theme: Theme
  /** Left column: usually the ticket stub, then the player list. */
  left?: ReactNode
  /** Right column: chat. */
  right?: ReactNode
  /** The settings cog. It hovers just off the top right corner of the right column, or in the main area's top right corner with mainOnly. */
  cog?: ReactNode
  /** Landing, Scene editor and Game ended use the main area only. */
  mainOnly?: boolean
  /**
   * With mainOnly: the stage grows with its content and the whole page
   * scrolls on a short window, instead of the stage scrolling inside itself.
   * The frame may also shrink below the usual minimum width.
   */
  pageScroll?: boolean
  /** With pageScroll: the main area's largest width, smallest height and the frame's smallest width, in px. */
  pageSize?: { width?: number; minHeight?: number; minWidth?: number }
  /** Shown on the players panel's expand button while it's collapsed, e.g. the player count. */
  leftBadge?: ReactNode
  /**
   * Keys for the new things in the chat panel, in arrival order, such as the
   * ids of messages from someone else (not your own). Whatever arrives while
   * chat is collapsed and closed is counted on its expand button.
   */
  rightActivity?: readonly ActivityKey[]
  /**
   * Shown in the main area's top-right corner while the players panel is
   * collapsed, for things that must stay in sight, such as the room code.
   */
  mainCorner?: ReactNode
  /** The main area: the theater or recording studio. Usually a Stage. */
  children: ReactNode
}

/** Measures the frame's own box, so a frame inside a narrower box or iframe collapses too. */
function useFrameLayout(ref: RefObject<HTMLElement | null>): FrameLayout {
  const [layout, setLayout] = useState<FrameLayout>(() =>
    typeof window === "undefined" ? frameLayout(Infinity) : frameLayout(window.innerWidth, window.innerHeight),
  )
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = (width: number, height: number) =>
      setLayout((prev) => {
        const next = frameLayout(width, height)
        return next.leftCollapsed === prev.leftCollapsed && next.rightCollapsed === prev.rightCollapsed && next.compact === prev.compact
          ? prev
          : next
      })
    // The height is the window's: the frame itself may be taller than it
    // (a scrolling page), but a short window is what makes a phone sideways.
    const height = () => el.ownerDocument.defaultView?.innerHeight ?? Infinity
    update(el.getBoundingClientRect().width, height())
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      update(entry.borderBoxSize?.[0]?.inlineSize ?? entry.target.getBoundingClientRect().width, height())
    })
    observer.observe(el)
    // A window that only gets shorter doesn't resize the frame (its height is at least the window's).
    const onResize = () => update(el.getBoundingClientRect().width, height())
    window.addEventListener("resize", onResize)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", onResize)
    }
  }, [ref])
  return layout
}

/** The device's rotation, e.g. "portrait-primary", or null where the browser can't say. */
function orientationType(win: Window): string | null {
  const type = win.screen.orientation?.type
  if (type) return type
  // Older iOS: the legacy window.orientation, in degrees.
  const legacy = (win as Window & { orientation?: number }).orientation
  return typeof legacy === "number" ? (Math.abs(legacy) === 90 ? "landscape-primary" : "portrait-primary") : null
}

/**
 * Whether the window is a phone held sideways (frame-layout.ts isSideways).
 * Only read on a compact frame. In an iframe (like #mocks on a desktop) the
 * rotation is the desktop's, so the iframe's own size decides.
 */
function useSideways(ref: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [sideways, setSideways] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    const win = el?.ownerDocument.defaultView
    if (!enabled || !el || !win) {
      setSideways(false)
      return
    }
    const update = () => setSideways(isSideways(orientationType(win), win.innerWidth, win.innerHeight))
    update()
    win.addEventListener("resize", update)
    win.screen.orientation?.addEventListener("change", update)
    win.addEventListener("orientationchange", update)
    return () => {
      win.removeEventListener("resize", update)
      win.screen.orientation?.removeEventListener("change", update)
      win.removeEventListener("orientationchange", update)
    }
  }, [ref, enabled])
  return sideways
}

type SideMode = "docked" | "open" | "closed"

function sideVariants(side: FrameSide): Variants {
  const away = side === "left" ? -18 : 18
  return {
    docked: { opacity: 1, x: 0, scale: 1, transition: { duration: 0 } },
    open: { opacity: 1, x: 0, scale: 1, transition: PANEL_SPRING },
    closed: { opacity: 0, x: away, scale: 0.97, transition: { duration: 0.14, ease: "easeIn" } },
  }
}
const VARIANTS: Record<FrameSide, Variants> = { left: sideVariants("left"), right: sideVariants("right") }
/** On a compact (phone) frame, both panels are sheets that slide up from the bottom. */
const SHEET_VARIANTS: Variants = {
  docked: { opacity: 1, y: 0, transition: { duration: 0 } },
  open: { opacity: 1, y: 0, transition: PANEL_SPRING },
  closed: { opacity: 0, y: 40, transition: { duration: 0.14, ease: "easeIn" } },
}

/**
 * The shared three-part layout every in-room screen uses. The background fills
 * the window; the layout itself stops growing at a max width and centres.
 *
 * The side panels keep a fixed width. When the frame is too thin for the stage
 * they collapse into expand buttons at its edges, chat first (frame-layout.ts
 * has the thresholds). An expand button pops its panel out over the stage; the
 * button again, a click anywhere else or Escape closes it. Panels stay mounted
 * either way, so chat drafts, scroll and avatar reactions carry on while
 * collapsed.
 *
 * On a compact (phone) frame the stage fills the screen under a slim top bar
 * holding both expand buttons, the main corner (room code) and the cog, and the
 * panels slide up from the bottom as sheets over a dimmed stage.
 */
export function AppFrame({ theme, left, right, cog, mainOnly, pageScroll, pageSize, leftBadge, rightActivity, mainCorner, children }: AppFrameProps) {
  const frame = useRef<HTMLDivElement>(null)
  const layout = useFrameLayout(frame)
  const sideways = useSideways(frame, layout.compact)
  const compactClass = layout.compact ? ` dt-frame--compact${sideways ? " dt-frame--sideways" : ""}` : ""
  // Which collapsed panel is popped open, and under which layout. A layout
  // change docks or re-collapses panels, so they start closed again.
  const [opened, setOpened] = useState<{ side: FrameSide; layout: FrameLayout } | null>(null)
  const setOpenSide = (side: FrameSide | null) => setOpened(side ? { side, layout } : null)
  const asides = useRef<Record<FrameSide, HTMLElement | null>>({ left: null, right: null })
  const toggles = useRef<Record<FrameSide, HTMLSpanElement | null>>({ left: null, right: null })
  const scrim = useRef<HTMLDivElement | null>(null)

  const collapsed = { left: !mainOnly && layout.leftCollapsed, right: !mainOnly && layout.rightCollapsed }
  const open = opened && opened.layout === layout && collapsed[opened.side] ? opened.side : null
  const modeOf = (side: FrameSide): SideMode => (!collapsed[side] ? "docked" : open === side ? "open" : "closed")

  // Close on Escape, or a press anywhere outside the open panel and its button.
  // The phone scrim is left to its own click handler: closing on its press
  // would take it away mid-tap, and the tap's click would then land on
  // whatever it covered, such as the very button that opened the sheet.
  useEffect(() => {
    if (!open) return
    const inside = (target: EventTarget | null) =>
      target instanceof Node && Boolean(asides.current[open]?.contains(target) || toggles.current[open]?.contains(target))
    const onDown = (e: PointerEvent) => {
      if (!inside(e.target) && e.target !== scrim.current) setOpened(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      setOpened(null)
      if (inside(document.activeElement)) toggles.current[open]?.querySelector("button")?.focus()
    }
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  // Popping chat open puts the cursor in its message box, ready to type. Not
  // on a phone, where that would throw the on-screen keyboard over the sheet.
  useEffect(() => {
    if (!open || layout.compact) return
    asides.current[open]?.querySelector<HTMLElement>("input[type='text'], textarea")?.focus({ preventScroll: true })
  }, [open, layout.compact])

  // The last chat activity seen, for the unread count on its expand button.
  // Caught up whenever chat is in sight (adjusting state during render, not in
  // an effect), so history already there on mount never counts.
  const rightHidden = collapsed.right && open !== "right"
  const latestActivity = rightActivity?.at(-1) ?? null
  const [seenActivity, setSeenActivity] = useState(latestActivity)
  if (!rightHidden && seenActivity !== latestActivity) setSeenActivity(latestActivity)
  const unread = rightHidden && rightActivity ? unreadCount(rightActivity, seenActivity) : 0
  const reduceMotion = useReducedMotion()

  if (mainOnly) {
    return (
      <div
        className={`dt-frame${pageScroll ? " dt-frame--page-scroll" : ""}${compactClass}`}
        data-theme={theme}
        ref={frame}
        style={
          {
            "--page-width": pageSize?.width ? `${pageSize.width}px` : undefined,
            "--page-min-height": pageSize?.minHeight ? `${pageSize.minHeight}px` : undefined,
            "--page-min-width": pageSize?.minWidth ? `${pageSize.minWidth}px` : undefined,
          } as CSSProperties
        }
      >
        <div className="dt-frame-grid dt-frame-grid--main-only">
          <main className="dt-frame-main">
            {children}
            {cog && <div className="dt-frame-corner">{cog}</div>}
          </main>
        </div>
      </div>
    )
  }

  const toggle = (side: FrameSide, icon: IconName, name: string, extra?: ReactNode, note?: string) => (
    <span
      className="dt-frame-toggle"
      ref={(el) => {
        toggles.current[side] = el
      }}
    >
      <IconButton
        icon={open === side ? "close" : icon}
        label={open === side ? `Hide ${name}` : `Show ${name}${note ? ` (${note})` : ""}`}
        variant={open === side ? "butter" : "ghost"}
        aria-expanded={open === side}
        aria-controls={`dt-frame-${side}`}
        className={open === side ? "is-open" : undefined}
        onClick={() => setOpenSide(open === side ? null : side)}
      />
      {open !== side && extra}
    </span>
  )

  const side = (which: FrameSide, content: ReactNode, after?: ReactNode) => {
    const mode = modeOf(which)
    return (
      <motion.aside
        id={`dt-frame-${which}`}
        ref={(el: HTMLElement | null) => {
          asides.current[which] = el
        }}
        className={`dt-frame-side dt-frame-${which}`}
        data-mode={mode}
        aria-label={which === "left" ? "Players" : "Chat"}
        inert={mode === "closed"}
        variants={layout.compact ? SHEET_VARIANTS : VARIANTS[which]}
        initial={false}
        animate={mode}
      >
        {content}
        {after}
      </motion.aside>
    )
  }

  const leftToggle = () =>
    toggle("left", "players", "players", leftBadge != null && <span className="dt-frame-badge">{leftBadge}</span>)
  const rightToggle = () =>
    toggle(
      "right",
      "chat",
      "chat",
      unread > 0 && (
        // Keyed by the count, so each new message pops it again.
        <motion.span
          key={unread}
          className="dt-frame-dot"
          aria-hidden="true"
          initial={reduceMotion ? false : { scale: unread === 1 ? 0 : 0.6 }}
          animate={{ scale: 1 }}
          transition={POP_SPRING}
        >
          {unreadLabel(unread)}
        </motion.span>
      ),
      unread > 0 ? `${unread} new message${unread === 1 ? "" : "s"}` : undefined,
    )

  if (layout.compact) {
    return (
      <div className={`dt-frame${compactClass}`} data-theme={theme} ref={frame}>
        <div className="dt-frame-grid" data-left="collapsed" data-right="collapsed">
          <div className="dt-frame-bar">
            {leftToggle()}
            <div className="dt-frame-bar-middle">{mainCorner}</div>
            {cog}
            {rightToggle()}
          </div>
          <main className="dt-frame-main">{children}</main>
          {open && <div className="dt-frame-scrim" aria-hidden="true" ref={scrim} onClick={() => setOpened(null)} />}
          {side("left", left)}
          {side("right", right)}
        </div>
      </div>
    )
  }

  return (
    <div className="dt-frame" data-theme={theme} ref={frame}>
      <div
        className="dt-frame-grid"
        data-left={collapsed.left ? "collapsed" : "docked"}
        data-right={collapsed.right ? "collapsed" : "docked"}
      >
        {collapsed.left && <div className="dt-frame-rail dt-frame-rail--left">{leftToggle()}</div>}
        {side("left", left)}
        <main className="dt-frame-main">
          {children}
          {collapsed.left && mainCorner && <div className="dt-frame-corner">{mainCorner}</div>}
        </main>
        {side("right", right, !collapsed.right && cog && <div className="dt-frame-cog">{cog}</div>)}
        {collapsed.right && (
          <div className="dt-frame-rail dt-frame-rail--right">
            {cog}
            {rightToggle()}
          </div>
        )}
      </div>
    </div>
  )
}

/** The game's name, set in the display face. */
export function Wordmark({ size = "md" }: { size?: "sm" | "md" | "xl" }) {
  return (
    <span className={`dt-wordmark dt-wordmark--${size}`}>
      <span className="dt-wordmark-a">dubbl</span>
      <span className="dt-wordmark-b">take</span>
      <span className="dt-wordmark-c">.io</span>
    </span>
  )
}
