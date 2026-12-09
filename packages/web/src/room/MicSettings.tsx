import { useEffect, useState } from "react"
import { useMicDevices } from "../audio/mic-device"
import { loadSyncOffsetMs, onSyncOffsetChange, saveSyncOffsetMs, SYNC_OFFSET_MAX_MS } from "../audio/sync-offset"
import { analytics } from "../analytics"
import { loadVoiceLevel, onVoiceLevelChange, saveVoiceLevel, VOICE_LEVEL_MAX, VOICE_LEVEL_MIN } from "../audio/voice-level"
import { Button } from "../ui"
import { MicTest } from "./MicTest"
import "./mic.css"

/** A saved setting, kept current when something else (the setup wizard) saves it. */
function useSetting(load: () => number, onChange: (listener: (value: number) => void) => () => void): number {
  const [value, setValue] = useState(load)
  useEffect(() => onChange(setValue), [onChange])
  return value
}

/** One labelled slider row: name (wrapping if long), slider, value. A double click resets it. */
export function SettingSlider(props: {
  label: string
  min: number
  max: number
  step: number
  value: number
  shown: string
  /** What the value means, for screen readers, when `shown` is terse. */
  spoken?: string
  onChange: (value: number) => void
  onReset?: () => void
}) {
  return (
    <div className="dt-mic-slider">
      <span className="dt-mic-slider-label">{props.label}</span>
      <input
        className="dt-slider"
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-label={props.label}
        aria-valuetext={props.spoken ?? props.shown}
        onChange={(e) => props.onChange(Number(e.target.value))}
        onDoubleClick={props.onReset}
      />
      <span className="dt-mic-slider-value">{props.shown}</span>
    </div>
  )
}

/**
 * Which mic to record with (audio/mic-device.ts). Hidden where there's
 * nothing to choose: a browser that can't list mics, or just one mic (an
 * iPhone, usually). While the browser hides the mics' names, a button asks
 * for mic access to show them.
 */
export function MicPicker({ disabled = false }: { disabled?: boolean }) {
  const mics = useMicDevices()
  if (!mics.options) return null
  if (mics.unnamed) {
    return (
      <div className="dt-cog-row">
        <Button variant="ghost" size="sm" icon="mic" disabled={disabled} onClick={() => void mics.revealNames()}>
          Choose a mic
        </Button>
      </div>
    )
  }
  if (mics.options.length < 2 && !mics.chosenMissing) return null
  return (
    <div className="dt-mic-picker">
      <select
        className="dt-input dt-mic-select"
        aria-label="Microphone"
        value={mics.chosenMissing ? "" : (mics.chosen ?? "")}
        disabled={disabled}
        onChange={(e) => {
          analytics.trackOnce("setting:mic", "settings_changed", { setting: "mic" })
          mics.choose(e.target.value || null)
        }}
      >
        <option value="">System default</option>
        {mics.options.map((o) => (
          <option key={o.deviceId} value={o.deviceId}>
            {o.label}
          </option>
        ))}
      </select>
      {mics.chosenMissing && <p className="dt-cog-note">Your chosen mic isn't plugged in, so the default is used.</p>}
    </div>
  )
}

/**
 * The settings cog's Microphone section, in the order a player goes
 * through it: pick a mic, hear how you sound, fine-tune the volume and
 * latency correction, or run the setup wizard again (mic-setup/MicWizard.tsx, which the
 * room shows over everything). Nothing here that opens the mic runs while
 * dubbing.
 */
export function MicSettings({ dubbing = false, onSetUp }: { dubbing?: boolean; onSetUp: () => void }) {
  const [testing, setTesting] = useState(false)
  const level = useSetting(loadVoiceLevel, onVoiceLevelChange)
  // How much earlier takes are moved, to cancel the recording delay.
  const correction = useSetting(loadSyncOffsetMs, onSyncOffsetChange)

  return (
    <div className="dt-mic-settings">
      <MicPicker disabled={dubbing || testing} />
      <MicTest
        disabled={dubbing}
        onActiveChange={setTesting}
        beside={
          <Button variant="ghost" size="sm" icon="mic" disabled={dubbing || testing} onClick={onSetUp}>
            Run mic setup
          </Button>
        }
      />
      <div className="dt-mic-levels">
        <SettingSlider
          label="Volume"
          min={VOICE_LEVEL_MIN}
          max={VOICE_LEVEL_MAX}
          step={0.05}
          value={level}
          shown={`${Math.round(level * 100)}%`}
          onChange={(v) => {
            analytics.trackOnce("setting:mic-volume", "settings_changed", { setting: "mic-volume" })
            saveVoiceLevel(v)
          }}
          onReset={() => saveVoiceLevel(1)}
        />
        <SettingSlider
          label="Latency correction"
          min={0}
          max={SYNC_OFFSET_MAX_MS}
          step={1}
          value={correction}
          shown={`${correction} ms`}
          spoken={`Corrects ${correction} ms of recording delay`}
          onChange={(ms) => {
            analytics.trackOnce("setting:latency", "settings_changed", { setting: "latency" })
            saveSyncOffsetMs(ms)
          }}
          onReset={() => saveSyncOffsetMs(null)}
        />
      </div>
      {dubbing && <p className="dt-cog-note">Mic tests are off while dubbing.</p>}
    </div>
  )
}
