import { useEffect } from "react"

/**
 * Keeps the screen on while in a room, where the browser can (Chrome,
 * Firefox 126 and Safari 16.4 on). A phone that locks itself mid-game puts
 * the page to sleep, which drops it from the room. The browser lets the
 * lock go whenever the page is hidden, so it's taken again on coming back.
 */
export function useWakeLock(): void {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let live = true
    const request = () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return
      navigator.wakeLock.request("screen").then(
        (sentinel) => {
          if (live) lock = sentinel
          else void sentinel.release()
        },
        // Refused (low battery, or a browser policy): the game works without it.
        () => {},
      )
    }
    request()
    document.addEventListener("visibilitychange", request)
    return () => {
      live = false
      document.removeEventListener("visibilitychange", request)
      void lock?.release().catch(() => {})
    }
  }, [])
}
