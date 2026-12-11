/**
 * The game's UI kit. Screens build from these instead of styling raw elements,
 * so the look stays in one place. See it all on the #styleguide page.
 */

import "../theme/fonts"
import "./ui.css"

export { AppFrame, Wordmark, type AppFrameProps, type FrameSide } from "./AppFrame"
export { Avatar, avatarColor, type AvatarProps } from "./Avatar"
export { Button, IconButton, type ButtonProps, type ButtonVariant, type IconButtonProps } from "./Button"
export { Card, Panel, RoomCodeChip, TicketStub, type CardProps, type PanelProps, type TicketStubProps } from "./Card"
export { ChatPanel, type ChatPanelMessage, type ChatPanelProps } from "./ChatPanel"
export { FloatingReactions, type FloatingReaction } from "./FloatingReactions"
export { Icon, ICON_NAMES, type IconName } from "./icons"
export { PlayerList, PlayerRow, type PlayerListProps, type PlayerRowProps } from "./PlayerList"
export { SettingsCog, type SettingsCogProps } from "./SettingsCog"
export { StableLabel } from "./StableLabel"
export { RecordingLight, TimerBar, TimerRing, type TimerProps } from "./Timer"
export * from "./transitions/clock"
export { FilmLeader, type FilmLeaderProps } from "./transitions/FilmLeader"
export { Splash, SPLASH_MS, type SplashProps } from "./transitions/Splash"
export { Curtains, Stage, transitionMs, Wipe, type StageProps, type StageTone, type StageTransition, type Theme } from "./transitions/Stage"
export { CHIP_SPRING, PANEL_SPRING, POP_SPRING } from "./springs"
export { FRAME_MIN_WIDTH, FRAME_SIZES, FULL_LAYOUT_MIN_WIDTH, LEFT_DOCKED_MIN_WIDTH, frameLayout, type FrameLayout } from "./frame-layout"
export { TICKET_ASPECT, TICKET_STUB_FRACTION, TicketArt } from "./TicketArt"
