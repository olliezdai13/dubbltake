import type { ButtonHTMLAttributes, ReactNode, Ref } from "react"
import { playSfx } from "../sfx/sfx"
import { Icon, type IconName } from "./icons"

export type ButtonVariant = "mint" | "red" | "butter" | "ghost"

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Mint is the main call to action; red for recording and big bright moments; ghost for secondary actions. */
  variant?: ButtonVariant
  size?: "sm" | "md" | "lg"
  icon?: IconName
  /** Plays the click sound. On by default; turn off where the screen plays its own. */
  clickSound?: boolean
  children?: ReactNode
  /** The button element itself (React 19 passes refs as props), e.g. to place a pop-up by it. */
  ref?: Ref<HTMLButtonElement>
}

/** A chunky button that presses down into its shadow when clicked. */
export function Button({ variant = "mint", size = "md", icon, clickSound = true, className, onClick, children, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={["dt-btn", `dt-btn--${variant}`, `dt-btn--${size}`, className].filter(Boolean).join(" ")}
      onClick={(e) => {
        if (clickSound) playSfx("click")
        onClick?.(e)
      }}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === "lg" ? 28 : size === "sm" ? 18 : 22} />}
      {children !== undefined && <span>{children}</span>}
    </button>
  )
}

export interface IconButtonProps extends Omit<ButtonProps, "icon" | "children"> {
  icon: IconName
  /** Required: it's the button's accessible name and its tooltip. */
  label: string
  /** Shows a small caption under the icon, for controls players need to learn. */
  caption?: boolean
}

/** A round icon-only button. Icons over text. */
export function IconButton({ icon, label, caption, variant = "ghost", size = "md", className, ...rest }: IconButtonProps) {
  const button = (
    <Button
      variant={variant}
      size={size}
      icon={icon}
      aria-label={label}
      title={label}
      className={["dt-icon-btn", className].filter(Boolean).join(" ")}
      {...rest}
    />
  )
  if (!caption) return button
  return (
    <span className="dt-icon-btn-wrap">
      {button}
      <span className="dt-icon-btn-caption">{label}</span>
    </span>
  )
}
