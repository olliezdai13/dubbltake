/**
 * Which mic to record with: the player's choice, saved in this browser, or the
 * system's default when there's none. Every mic the game opens goes through
 * MicRecorder.open, which asks for this one.
 *
 * The choice is only a preference (`ideal`), so if that mic is unplugged the
 * browser opens the default instead of failing. Browsers hide mic names until
 * mic access is allowed, so the list can come back unnamed: then the picker
 * asks for access first (`revealMicNames`).
 */

import { useCallback, useEffect, useState } from "react"
import { openMicStream, releaseMicStream } from "./mic-recorder"

const STORAGE_KEY = "dt-mic-device"

export interface MicOption {
  deviceId: string
  label: string
}

/** The chosen mic set during this visit, so it holds even where storage is blocked. undefined: not set this visit. */
let current: string | null | undefined
const listeners = new Set<(deviceId: string | null) => void>()

/** The chosen mic's id, or null for the system default. */
export function loadMicDeviceId(): string | null {
  if (current !== undefined) return current
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/** Saves the chosen mic; null goes back to the system default. */
export function saveMicDeviceId(deviceId: string | null): void {
  current = deviceId
  try {
    if (deviceId === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, deviceId)
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
  for (const listener of listeners) listener(deviceId)
}

export function onMicDeviceChange(listener: (deviceId: string | null) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The deviceId part of the mic's constraints. */
export function micDeviceConstraint(): Pick<MediaTrackConstraints, "deviceId"> {
  const id = loadMicDeviceId()
  return id ? { deviceId: { ideal: id } } : {}
}

/**
 * The mics to choose from, without Chrome's "default" and "communications"
 * stand-ins (the picker has its own "System default"). Names are empty
 * until mic access is allowed.
 */
export function micOptions(devices: readonly MediaDeviceInfo[]): MicOption[] {
  return devices
    .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications")
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Mic ${i + 1}` }))
}

function canList(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.enumerateDevices === "function"
}

export interface MicDevices {
  /** The mics there are, or null while looking. */
  options: MicOption[] | null
  /** Whether the browser is hiding the mics' names until mic access is allowed. */
  unnamed: boolean
  /** The chosen mic, or null for the system default. */
  chosen: string | null
  /** Whether the chosen mic isn't plugged in right now (the default is used instead). */
  chosenMissing: boolean
  choose: (deviceId: string | null) => void
  /** Opens the mic for a moment, so the browser shows the mics' names. */
  revealNames: () => Promise<void>
}

/** The mic list and choice, kept current as mics are plugged in and out. */
export function useMicDevices(): MicDevices {
  const [devices, setDevices] = useState<MediaDeviceInfo[] | null>(canList() ? null : [])
  const [chosen, setChosen] = useState(loadMicDeviceId)

  const refresh = useCallback(async () => {
    if (!canList()) return
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices())
    } catch {
      setDevices([])
    }
  }, [])

  useEffect(() => {
    void refresh()
    if (!canList()) return
    navigator.mediaDevices.addEventListener("devicechange", refresh)
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh)
  }, [refresh])

  useEffect(() => onMicDeviceChange(setChosen), [])

  const options = devices && micOptions(devices)
  const revealNames = useCallback(async () => {
    try {
      releaseMicStream(await openMicStream({ audio: true }))
    } catch {
      // Not allowed: the list stays unnamed.
    }
    await refresh()
  }, [refresh])

  return {
    options,
    unnamed: !!devices?.some((d) => d.kind === "audioinput" && !d.label),
    chosen,
    chosenMissing: !!options && chosen !== null && !options.some((o) => o.deviceId === chosen),
    choose: saveMicDeviceId,
    revealNames,
  }
}
