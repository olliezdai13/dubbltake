import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { setChannelMuted, setChannelVolume, useVolumeMix, type MixChannel } from "../audio/volume-mix"
import { analytics, useAnalyticsSetting } from "../analytics"
import { useSfxSettings } from "../sfx/sfx"
import { Button, IconButton } from "./Button"

const CHANNELS: { channel: MixChannel; label: string; name: string }[] = [
  { channel: "master", label: "Master", name: "all sound" },
  { channel: "sfx", label: "SFX", name: "sound effects" },
  { channel: "scene", label: "Scene", name: "the scene" },
]

const noteVolumeChange = () => analytics.trackOnce("setting:volume", "settings_changed", { setting: "volume" })

/** The volume mix (audio/volume-mix.ts): Master, SFX and Scene, each a slider and a mute button. */
function SoundMix() {
  const mix = useVolumeMix()
  const sfx = useSfxSettings()
  return (
    <div className="dt-cog-mix">
      {CHANNELS.map(({ channel, label, name }) => {
        const { volume, muted } = mix[channel]
        const off = muted || (channel !== "master" && mix.master.muted)
        return (
          <div className="dt-cog-mix-row" key={channel}>
            <span className="dt-cog-mix-label">{label}</span>
            <input
              className="dt-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              disabled={off}
              aria-label={`${label} volume`}
              aria-valuetext={`${Math.round(volume * 100)}%`}
              onChange={(e) => {
                noteVolumeChange()
                setChannelVolume(channel, Number(e.target.value))
              }}
            />
            <IconButton
              icon={muted ? "mute" : "volume"}
              label={muted ? `Unmute ${name}` : `Mute ${name}`}
              size="sm"
              variant={muted ? "red" : "ghost"}
              onClick={() => {
                noteVolumeChange()
                setChannelMuted(channel, !muted)
              }}
            />
          </div>
        )
      })}
      {sfx.quiet && <p className="dt-cog-note">Sound effects are quiet while recording.</p>}
    </div>
  )
}

/** The usage stats opt-out (analytics/). On unless turned off, and always off when the browser sends Global Privacy Control. */
function UsageStats() {
  const { enabled, blockedByBrowser } = useAnalyticsSetting()
  return (
    <>
      <label className="dt-cog-check">
        <input
          type="checkbox"
          checked={enabled && !blockedByBrowser}
          disabled={blockedByBrowser}
          onChange={(e) => analytics.setEnabled(e.target.checked)}
        />
        Share anonymous usage stats
      </label>
      <p className="dt-cog-note">
        {blockedByBrowser
          ? "Off, as your browser asks sites not to track."
          : "No names, voice, chat, or your own scenes are ever shared."}
      </p>
    </>
  )
}

export interface SettingsCogProps {
  /**
   * Host only: sends everyone back to the lobby. Available on every in-room
   * screen. Leave it out for everyone else.
   */
  onReturnToLobby?: () => void
  /** The mic calibration. A placeholder shows until it's given. */
  micTest?: ReactNode
  /** Leaving the room, for everyone. */
  onLeave?: () => void
  leaveLabel?: string
  /** Anything else for this screen. */
  children?: ReactNode
  /** Starts with the popover open: for #mocks and #styleguide. */
  defaultOpen?: boolean
}

/** The settings cog and its popover. */
export function SettingsCog({ onReturnToLobby, micTest, onLeave, leaveLabel = "Leave room", children, defaultOpen = false }: SettingsCogProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [confirming, setConfirming] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return
      setOpen(false)
      setConfirming(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div className="dt-cog" ref={root}>
      <IconButton icon="cog" label="Settings" variant="ghost" className={open ? "is-open" : undefined}
        onClick={() => {
          setConfirming(false)
          setOpen(!open)
        }}
      />
      <AnimatePresence>
        {open && (
          <motion.div
            className="dt-cog-pop"
            role="dialog"
            aria-label="Settings"
            initial={{ opacity: 0, y: -10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96, transition: { duration: 0.1 } }}
            transition={{ type: "spring", stiffness: 600, damping: 30 }}
          >
            <section className="dt-cog-section">
              <h4>Sound</h4>
              <SoundMix />
            </section>
            <section className="dt-cog-section">
              <h4>Microphone</h4>
              {micTest ?? (
                <div className="dt-cog-row">
                  <Button variant="ghost" size="sm" icon="mic" disabled>
                    Run mic setup
                  </Button>
                  <span className="dt-wip">WIP</span>
                </div>
              )}
            </section>
            <section className="dt-cog-section">
              <h4>Privacy</h4>
              <UsageStats />
            </section>
            {children}
            {(onReturnToLobby || onLeave) && (
              <section className="dt-cog-section dt-cog-section--actions">
                {onReturnToLobby &&
                  (confirming ? (
                    <Button
                      variant="red"
                      size="sm"
                      icon="door"
                      onClick={() => {
                        setOpen(false)
                        onReturnToLobby()
                      }}
                    >
                      Sure? Everyone goes back
                    </Button>
                  ) : (
                    <Button variant="butter" size="sm" icon="door" onClick={() => setConfirming(true)}>
                      Return everyone to lobby
                    </Button>
                  ))}
                {onLeave && (
                  <Button variant="ghost" size="sm" onClick={onLeave}>
                    {leaveLabel}
                  </Button>
                )}
              </section>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
