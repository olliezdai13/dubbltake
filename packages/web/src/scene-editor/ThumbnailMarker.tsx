import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { formatTime, fractionAt, msAt, stepThumbnailMs } from "./timeline-model"
import { drawThumbnail } from "./thumbnail"

export interface ThumbnailMarkerProps {
  durationMs: number
  /** Where the thumbnail is taken from now. */
  atMs: number
  /** The scene's video, for the preview (a video element of its own, so the editor's player stays put). */
  videoUrl: string
  disabled: boolean
  /** Letting go of the marker, or Enter: the thumbnail is taken from here. */
  onPlace: (ms: number) => void
}

/** How wide the pop-up is, to keep it inside the timeline. */
const POPUP_HALF_WIDTH = 130

/**
 * The thumbnail's marker: an inverted triangle in a strip above the timeline,
 * at the frame the thumbnail is taken from. Hovering it shows that frame in a
 * pop-up titled "Thumbnail selection"; dragging it (or pressing anywhere on the
 * strip) moves it, and the pop-up follows with the frame under it, live;
 * letting go places the thumbnail there. From the keyboard: arrows move it a
 * frame (a second with Shift), Enter places it, Escape puts it back.
 */
export function ThumbnailMarker({ durationMs, atMs, videoUrl, disabled, onPlace }: ThumbnailMarkerProps) {
  const stripRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  /** Where the marker is being moved to, before it's placed. Null when it's where the thumbnail is. */
  const [movingMs, setMovingMs] = useState<number | null>(null)
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const [width, setWidth] = useState(0)
  const dragging = useRef<number | null>(null)

  const shownMs = movingMs ?? atMs
  const open = movingMs !== null || hover || focused
  useFramePreview(videoUrl, canvasRef, open ? shownMs : null)

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const observer = new ResizeObserver(() => setWidth(strip.clientWidth))
    observer.observe(strip)
    setWidth(strip.clientWidth)
    return () => observer.disconnect()
  }, [])

  function pointerMs(e: { clientX: number }): number {
    const rect = stripRef.current!.getBoundingClientRect()
    return msAt(e.clientX - rect.left, rect.width, durationMs)
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = e.pointerId
    setMovingMs(pointerMs(e))
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragging.current === e.pointerId) setMovingMs(pointerMs(e))
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragging.current !== e.pointerId) return
    dragging.current = null
    onPlace(pointerMs(e))
    setMovingMs(null)
  }

  function onPointerCancel() {
    dragging.current = null
    setMovingMs(null)
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault()
      setMovingMs(stepThumbnailMs(shownMs, e.key === "ArrowLeft" ? -1 : 1, e.shiftKey, durationMs))
    } else if (e.key === "Enter" && movingMs !== null) {
      e.preventDefault()
      onPlace(movingMs)
      setMovingMs(null)
    } else if (e.key === "Escape" && movingMs !== null) {
      e.preventDefault()
      e.stopPropagation()
      setMovingMs(null)
    }
  }

  const x = fractionAt(shownMs, durationMs) * width
  const popupLeft = Math.min(Math.max(x, POPUP_HALF_WIDTH), Math.max(POPUP_HALF_WIDTH, width - POPUP_HALF_WIDTH))

  return (
    <div
      ref={stripRef}
      className={`ed-thumb-strip${disabled ? " is-disabled" : ""}${movingMs !== null ? " is-moving" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <button
        type="button"
        className="ed-thumb-marker"
        style={{ left: `${fractionAt(shownMs, durationMs) * 100}%` }}
        role="slider"
        aria-label="Thumbnail frame"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={Math.round(shownMs)}
        aria-valuetext={formatTime(shownMs)}
        disabled={disabled}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          setMovingMs(null)
        }}
        onKeyDown={onKeyDown}
      >
        <svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true">
          <path d="M1.5 1.5h13L8 10.5z" />
        </svg>
      </button>
      <div className={`dt-pop ed-thumb-pop${open ? " is-open" : ""}`} style={{ left: popupLeft }} aria-hidden={!open}>
        <span className="dt-pop-title">Thumbnail selection</span>
        <canvas ref={canvasRef} className="ed-thumb-pop-frame" />
        <span className="ed-thumb-pop-time">{movingMs !== null ? `${formatTime(shownMs)} (let go to place)` : formatTime(shownMs)}</span>
      </div>
    </div>
  )
}

/**
 * Draws the video's frame at `ms` onto the canvas, from a hidden video
 * element of its own. Seeks are one at a time: while one is under way,
 * only the latest wanted time is kept, so a fast drag never queues up.
 */
function useFramePreview(videoUrl: string, canvasRef: { current: HTMLCanvasElement | null }, ms: number | null) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const want = useRef<number | null>(null)
  const busy = useRef(false)
  const ready = useRef(false)

  // Reads only refs, so one function does for the component's life.
  const seekNext = useRef(() => {
    const video = videoRef.current
    if (!video || !ready.current || busy.current || want.current === null) return
    busy.current = true
    video.currentTime = Math.min(want.current / 1000, Math.max(0, video.duration - 0.05))
    want.current = null
  })

  useEffect(() => {
    const video = document.createElement("video")
    video.muted = true
    video.preload = "auto"
    video.src = videoUrl
    videoRef.current = video
    ready.current = false
    busy.current = false
    const onLoaded = () => {
      ready.current = true
      seekNext.current()
    }
    const onSeeked = () => {
      busy.current = false
      if (canvasRef.current) drawThumbnail(video, canvasRef.current)
      seekNext.current()
    }
    video.addEventListener("loadeddata", onLoaded)
    video.addEventListener("seeked", onSeeked)
    return () => {
      video.removeEventListener("loadeddata", onLoaded)
      video.removeEventListener("seeked", onSeeked)
      video.removeAttribute("src")
      video.load()
      videoRef.current = null
    }
  }, [videoUrl, canvasRef])

  useEffect(() => {
    if (ms === null) return
    want.current = ms
    seekNext.current()
  }, [ms])
}
