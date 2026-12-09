import { AnimatePresence, motion, type Variants } from "motion/react"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { msToSeconds, type DubRef, type GameClient, type SceneClip, type SceneRole, type UploadStatus } from "@dubbltake/shared"
import { audioError, audioLog } from "../audio/audio-log"
import { encodeTake } from "../audio/encode-take"
import { DEFAULT_RECORDING_WINDOW, type TimeRange } from "../audio/recording-window"
import { loadSyncOffsetMs } from "../audio/sync-offset"
import { loadVoiceLevel } from "../audio/voice-level"
import type { AudioLayer } from "../audio/scene-player"
import type { Take, TakeStage } from "../audio/take-recorder"
import { VoiceTimeline, type TimelineLane } from "../audio/VoiceTimeline"
import type { LocalScene } from "../scene-editor/load-scene"
import { Button, Icon, IconButton, RecordingLight, TimerBar } from "../ui"
import { CHIP_SPRING } from "../ui/springs"
import { anySending, lineState, linesByRole, linesHave, startIndex, unrecordedCount, type LineInfo } from "./desk-lines"
import { contentFits, fitFontSize, SCRIPT_MAX_PX, scriptMinPx } from "./script-fit"
import type { StudioTools } from "./use-studio"

interface DubbingDeskProps {
  /** The scene, decoded. Plays in `video`, which `tools` drives. */
  media: LocalScene
  tools: () => StudioTools
  /** The round's video, placed on the desk (room/round.tsx, SceneVideo). */
  video: ReactNode
  roles: readonly SceneRole[]
  /** The player's own lines, in scene order. The desk groups them by role (desk-lines.ts, linesByRole). */
  lines: readonly SceneClip[]
  ownId: string
  /** The takes the host has, from the game state. */
  dubs: Record<string, DubRef>
  /** Sends the takes, and says where each is at. */
  client: GameClient
  /** The shared deadline, and when dubbing started, on the host's clock. No deadline in Solo with no time limit. */
  startsAt: number
  endsAt: number | null
  hostNow: () => number
  /**
   * Whether the player has finished (they're in the waiting room). That's
   * final; the desk stays mounted but shows nothing.
   */
  done: boolean
  onDone: () => void
}

/** What the player has recorded for one line. */
interface LineTakes {
  /** The latest take, the one that counts. */
  take: Take
  /** How many takes they've made of this line, for end-of-game trophies. */
  count: number
}

type Activity = { kind: "idle" } | { kind: "playing"; label: string } | TakeStage

/** Below this peak level a take probably didn't hear the player. */
const QUIET_TAKE_DB = -45

/**
 * Recording your lines. The lines are grouped by role: all of one role's lines
 * in scene order, then the next role's, roles in the order they first speak.
 * Each line opens by playing the original, then the player can play the
 * original again, listen to it without the voice (or with their take), record
 * and re-record, skip ahead and go back. While a take is recording, Done ends
 * it there and keeps it, for a player who has finished their line before the
 * take ends by itself.
 *
 * Every take is sent to the host as soon as it's recorded. A player who
 * re-joins starts at their first line (in that order) the host has no take of.
 * When the shared deadline passes, a take in progress stops and is sent as it
 * is, no new ones start, and the player moves to the waiting room once their
 * takes are on their way.
 *
 * The mic stays closed except around takes: it's opened for the first take and
 * closed again whenever the player leaves the desk. The recording light shows
 * while a take is under way.
 */
export function DubbingDesk(props: DubbingDeskProps) {
  const { media, tools, video, roles, ownId, dubs, client, startsAt, endsAt, hostNow, done, onDone } = props
  const lines = useMemo(() => linesByRole(props.lines), [props.lines])
  const ownDub = (clipId: string) => (dubs[clipId]?.playerId === ownId ? dubs[clipId] : undefined)
  const [index, setIndex] = useState(() => startIndex(lines, (l) => ownDub(l.id) !== undefined))
  /** Which way the last step went: a new role's chip comes in from the right going forward, from the left going back. */
  const [direction, setDirection] = useState<1 | -1>(1)
  const [takes, setTakes] = useState<ReadonlyMap<string, LineTakes>>(new Map())
  const [activity, setActivity] = useState<Activity>({ kind: "idle" })
  const [sceneTime, setSceneTime] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmFinish, setConfirmFinish] = useState(false)
  /**
   * Bumped by each playback or take. One that was interrupted finishes after
   * its replacement has started, and must not set the activity back to idle.
   */
  const activityRef = useRef(0)
  const timeUp = useTimeUp(endsAt, hostNow)

  // Time's up: keep what's been recorded of a take in progress.
  useEffect(() => {
    if (timeUp) tools().recorder.finishEarly()
  }, [timeUp, tools])

  // Leaving the desk (finished, or the round moved on) closes the mic.
  useEffect(() => {
    if (done) closeMic(tools)
  }, [done, tools])
  useEffect(() => () => closeMic(tools), [tools])

  const line = lines[index]
  const lineTakes = line ? takes.get(line.id) : undefined
  const busy = activity.kind !== "idle"
  const roleName = (roleId: string) => roles.find((r) => r.id === roleId)?.name ?? "?"

  /**
   * Starts a playback or take. The playhead is hidden until this run reports
   * its own scene time, so it never shows where the last one stopped, and
   * only this run can move it.
   */
  function begin(next: Activity): { end: () => void; onProgress: (sceneTime: number) => void } {
    const id = ++activityRef.current
    setActivity(next)
    setSceneTime(null)
    return {
      end: () => {
        if (activityRef.current === id) setActivity({ kind: "idle" })
      },
      onProgress: (sceneTime) => {
        if (activityRef.current === id) setSceneTime(sceneTime)
      },
    }
  }

  async function play(label: string, range: TimeRange, layers: AudioLayer[], videoAudio = false) {
    const { end, onProgress } = begin({ kind: "playing", label })
    try {
      const playback = await tools().player.play(range, layers, { videoAudio, onProgress })
      if ((await playback.finished) === "stalled") setMessage("The browser paused the sound. Tap to try again.")
    } catch (e) {
      // Most likely the browser blocked autoplay. The buttons still work.
      setMessage(`Couldn't play: ${errorText(e)}`)
    } finally {
      end()
    }
  }

  /** Each line opens with the original, as the player hasn't heard it yet. */
  function openLine(next: SceneClip) {
    setMessage(null)
    void play("Original", clipRange(next), [], true)
  }

  // The first line opens when dubbing starts; later ones from the controls.
  const openFirstLine = useEffectEvent(() => {
    if (lines[index] && !done && !timeUp) openLine(lines[index])
  })
  useEffect(() => {
    // Starting playback is the external effect here; its state update is just the "playing" status.
    // oxlint-disable-next-line react/set-state-in-effect
    openFirstLine()
  }, [media])

  // Only the role's audio: the original voice cut to the line, and the take.
  // Its window is the line's recording window, widened to fit the take, so
  // it doesn't jump between Original, Record and Listen.
  const take = lineTakes?.take
  const timeline = useMemo(() => {
    if (!line) return null
    const window = DEFAULT_RECORDING_WINDOW
    const range = clipRange(line)
    // The whole lead-in shows, even the part before the scene starts (the
    // silence near the scene's start, below 0), so the player sees the line coming.
    let start = range.start - window.leadInSec
    let end = Math.min(msToSeconds(media.media.original.durationMs), range.end + window.tailSec)
    if (take) {
      start = Math.min(start, take.sceneStart)
      end = Math.max(end, take.sceneStart + take.buffer.duration)
    }
    const lanes: TimelineLane[] = [
      { label: "Original", layers: [{ buffer: media.voice, sceneOffset: 0, from: range.start, to: range.end }] },
      { label: "You", layers: take ? [{ buffer: take.buffer, sceneOffset: take.sceneStart }] : [] },
    ]
    return { window: { start, end }, lanes, marks: [range] }
  }, [media, line, take])

  function listen() {
    if (!line || !take) return
    const noVoice: AudioLayer = { buffer: media.noVoice, sceneOffset: 0 }
    const range = { start: take.sceneStart, end: take.sceneStart + take.buffer.duration }
    void play("Your take", range, [noVoice, { buffer: take.buffer, sceneOffset: take.sceneStart }])
  }

  async function record() {
    if (!line || timeUp) return
    const { recorder } = tools()
    const clipId = line.id
    const { end, onProgress } = begin({ kind: "playing", label: "Getting ready" })
    try {
      // The first take asks for the mic; the message clears once recording gets going.
      setMessage(recorder.micInfo ? null : "Allow microphone access to record.")
      const onStage = (stage: TakeStage) => {
        setMessage(null)
        setActivity(stage)
      }
      const take = await recorder.record(
        line,
        { noVoice: media.noVoice, voice: media.voice, durationSec: msToSeconds(media.media.original.durationMs) },
        // This device's offset and voice level, from the mic calibration in the settings cog.
        { window: DEFAULT_RECORDING_WINDOW, manualOffsetMs: loadSyncOffsetMs(), voiceLevel: loadVoiceLevel(), onStage, onProgress },
      )
      if (!take) return
      // Counting on from takes made before a re-join, which the host knows about.
      const count = (takes.get(clipId)?.count ?? ownDub(clipId)?.takeCount ?? 0) + 1
      setTakes((prev) => new Map(prev).set(clipId, { take, count }))
      void sendTake(clipId, take, count)
      if (take.peakDb < QUIET_TAKE_DB) setMessage("That take was very quiet. Check your microphone is the right one.")
    } catch (e) {
      setMessage(micErrorText(e))
    } finally {
      // However the take went, the desk is ready to record again.
      end()
    }
  }

  /** Encodes a take and hands it to the client, which sends it to the host. */
  function sendTake(clipId: string, take: Take, takeCount: number) {
    return client
      .sendTake(clipId, async () => {
        audioLog(`upload ${clipId}: encoding ${take.buffer.duration.toFixed(2)} s`)
        try {
          const file = await encodeTake(take.buffer)
          audioLog(`upload ${clipId}: encoded, ${file.length} bytes; sending`)
          return { file, sceneStartMs: Math.max(0, Math.round(take.sceneStart * 1000)), takeCount, complete: take.complete }
        } catch (e) {
          audioError(`upload ${clipId}: encoding failed`, e)
          setMessage(`Couldn't send that take: ${errorText(e)}`)
          throw e
        }
      })
      .then(
        () => audioLog(`upload ${clipId}: prepared`, client.uploadStatus(clipId)),
        (e: unknown) => audioError(`upload ${clipId}: failed`, e),
      )
  }

  function stop() {
    audioLog(`desk: stop (${activity.kind})`)
    const { recorder, player } = tools()
    recorder.cancel()
    player.stop()
  }

  /** Ends the take now, keeping what was recorded: the player has said their line. */
  function finishTake() {
    audioLog("desk: done")
    tools().recorder.finishEarly()
  }

  function goTo(next: number) {
    if (busy) stop()
    setConfirmFinish(false)
    setDirection(next < index ? -1 : 1)
    setIndex(next)
    openLine(lines[next])
  }

  const info: LineInfo[] = lines.map((l) => {
    const upload = client.uploadStatus(l.id)?.state ?? null
    return { hasTake: takes.has(l.id) || ownDub(l.id) !== undefined, upload }
  })
  const sending = anySending(info)
  const unrecorded = unrecordedCount(info)
  const last = index === lines.length - 1

  function finish() {
    if (busy) stop()
    if (unrecorded > 0 && !confirmFinish) return setConfirmFinish(true)
    setConfirmFinish(false)
    onDone()
  }

  // Out of time: off to the waiting room, once the last takes are on their way
  // (the round can end as soon as everyone's done).
  const leaveWhenTimeUp = useEffectEvent(() => onDone())
  useEffect(() => {
    if (timeUp && !busy && !sending && !done) leaveWhenTimeUp()
  }, [timeUp, busy, sending, done])

  if (done) return null

  const micLive = activity.kind === "recording"
  const recorded = lineTakes !== undefined || (line !== undefined && ownDub(line.id) !== undefined)
  const status = line ? client.uploadStatus(line.id) : null

  return (
    <div className="dt-desk">
      <div className="dt-desk-top">
        <span className="dt-desk-progress">
          Line {index + 1} <span className="dt-desk-progress-of">of {lines.length}</span>
        </span>
        <LinePips info={info} roleIds={lines.map((l) => l.roleId)} current={index} disabled={timeUp} onPick={goTo} />
        <RecordingLight on={micLive} />
      </div>

      <div className={`dt-desk-video${micLive ? " is-live" : ""}`}>
        {video}
        <VideoCue activity={activity} sceneTime={sceneTime} />
      </div>

      {line && (
        <div className="dt-desk-script">
          <RoleChip roleId={line.roleId} name={roleName(line.roleId)} direction={direction} />
          <ScriptLine text={line.line} />
        </div>
      )}

      {timeline && (
        <div className="dt-desk-timeline">
          <VoiceTimeline
            window={timeline.window}
            lanes={timeline.lanes}
            marks={timeline.marks}
            playhead={busy ? sceneTime : null}
          />
        </div>
      )}

      {line && !confirmFinish && (
        <div className="dt-desk-controls">
          <IconButton icon="previous" label="Previous" caption disabled={index === 0} onClick={() => goTo(index - 1)} clickSound={false} />
          <IconButton
            icon="original"
            label="Original"
            caption
            disabled={busy}
            onClick={() => void play("Original", clipRange(line), [], true)}
            clickSound={false}
          />
          {micLive ? (
            <IconButton icon="check" label="Done" caption variant="mint" size="lg" className="dt-desk-record" onClick={finishTake} clickSound={false} />
          ) : busy ? (
            <IconButton icon="stop" label="Stop" caption variant="red" size="lg" className="dt-desk-record" onClick={stop} clickSound={false} />
          ) : (
            <IconButton
              icon="record"
              label={recorded ? "Re-record" : "Record"}
              caption
              variant="red"
              size="lg"
              className="dt-desk-record"
              disabled={timeUp}
              onClick={() => void record()}
              clickSound={false}
            />
          )}
          {/* Nothing to listen to until this line has a take here. */}
          <IconButton icon="play" label="Listen" caption disabled={busy || !take} onClick={listen} clickSound={false} />
          {last ? (
            <IconButton
              icon="finish"
              label={sending ? "Sending" : "Finish"}
              caption
              variant="mint"
              disabled={sending}
              onClick={finish}
              clickSound={false}
            />
          ) : (
            <IconButton icon="next" label="Next" caption variant="mint" onClick={() => goTo(index + 1)} clickSound={false} />
          )}
        </div>
      )}

      {confirmFinish && (
        <div className="dt-desk-confirm" role="alertdialog" aria-label="Finish with lines unrecorded?">
          <p>
            <strong>{linesHave(unrecorded)} no take yet.</strong> {unrecorded === 1 ? "It'll" : "They'll"} play silent in the reveal.
          </p>
          <div className="dt-desk-confirm-actions">
            <Button variant="ghost" size="sm" onClick={() => setConfirmFinish(false)} clickSound={false}>
              Keep dubbing
            </Button>
            <Button variant="mint" size="sm" icon="finish" onClick={finish} disabled={sending} clickSound={false}>
              Finish anyway
            </Button>
          </div>
        </div>
      )}

      <div className="dt-desk-status" role="status">
        {timeUp ? (
          <strong>Time's up! Sending your last takes...</strong>
        ) : (
          line && activity.kind === "idle" && <LineStatus takes={lineTakes} upload={status} onRetry={() => client.retryTake(line.id)} />
        )}
        {message && <span className="dt-desk-message">{message}</span>}
      </div>

      {/* Untimed dubbing has no timer, and nothing in its place. */}
      {endsAt !== null && (
        <div className="dt-desk-footer">
          <TimerBar endsAt={endsAt} durationMs={Math.max(1, endsAt - startsAt)} hostNow={hostNow} label="Time left" urgentAt={10} />
        </div>
      )}
    </div>
  )
}

/** Whether the shared deadline has passed. Re-renders once, when it does. */
function useTimeUp(endsAt: number | null, hostNow: () => number): boolean {
  const [up, setUp] = useState(() => endsAt !== null && hostNow() >= endsAt)
  useEffect(() => {
    if (endsAt === null) return setUp(false)
    const check = () => setUp(hostNow() >= endsAt)
    check()
    const timer = window.setInterval(check, 250)
    return () => window.clearInterval(timer)
  }, [endsAt, hostNow])
  return up
}

/** One pip per line: filled once it has a take, outlined for the current one. Click to jump to a line. A gap sets each role's lines apart. */
function LinePips({
  info,
  roleIds,
  current,
  disabled,
  onPick,
}: {
  info: LineInfo[]
  roleIds: readonly string[]
  current: number
  disabled: boolean
  onPick: (i: number) => void
}) {
  if (info.length < 2) return <span className="dt-desk-pips" />
  return (
    <span className="dt-desk-pips">
      {info.map((l, i) => {
        const state = lineState(l)
        return (
          <button
            key={i}
            type="button"
            className={`dt-desk-pip is-${state}${i === current ? " is-current" : ""}${i > 0 && roleIds[i] !== roleIds[i - 1] ? " is-role-start" : ""}`}
            aria-label={`Line ${i + 1}${state === "empty" ? ", not recorded" : ", recorded"}`}
            aria-current={i === current ? "step" : undefined}
            disabled={disabled || i === current}
            onClick={() => onPick(i)}
          />
        )
      })}
    </span>
  )
}

/**
 * What's happening, over the video. During a take's short lead-in there's no
 * count (the timeline's playhead shows the line coming), then the cue.
 */
function VideoCue({ activity, sceneTime }: { activity: Activity; sceneTime: number | null }) {
  if (activity.kind === "recording") {
    if (sceneTime === null || sceneTime < activity.clipStart) return null
    return (
      <span className="dt-desk-chip is-rec" aria-live="polite">
        Your line!
      </span>
    )
  }
  if (activity.kind === "playing") {
    return (
      <span className="dt-desk-chip is-play">
        <Icon name="play" size={14} /> {activity.label}
      </span>
    )
  }
  return null
}

/** Whether a line is recorded, and whether the host has it. */
function LineStatus({ takes, upload, onRetry }: { takes: LineTakes | undefined; upload: UploadStatus | null; onRetry: () => void }) {
  if (!takes) {
    return upload?.state === "sent" ? (
      <span>Sent before you re-joined. Re-record to replace it.</span>
    ) : (
      <span className="dt-desk-muted">Not recorded yet</span>
    )
  }
  const count = `${takes.count} ${takes.count === 1 ? "take" : "takes"}`
  switch (upload?.state) {
    case "sent":
      return (
        <span className="dt-desk-ok">
          <Icon name="check" size={16} /> Recorded, {count}. Sent.
        </span>
      )
    case "failed":
      return (
        <span>
          Recorded, {count}. Couldn't send it.{" "}
          <Button variant="butter" size="sm" onClick={onRetry} clickSound={false}>
            Send again
          </Button>
        </span>
      )
    default:
      return <span className="dt-desk-muted">Recorded, {count}. Sending...</span>
  }
}

/** Stops any take and releases the mic. The next take opens it again, without asking for permission twice. */
function closeMic(tools: () => StudioTools): void {
  try {
    tools().recorder.close()
  } catch {
    // The scene's audio is already gone, and the mic with it.
  }
}

/** How far a role chip slides on its way in or out, in px. */
const CHIP_SLIDE_PX = 48

/** Forward (1): the old role leaves to the left, the new one comes in from the right. Back (-1): the other way round. */
const chipSlide: Variants = {
  enter: (direction: 1 | -1) => ({ x: direction * CHIP_SLIDE_PX, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (direction: 1 | -1) => ({ x: -direction * CHIP_SLIDE_PX, opacity: 0 }),
}

/**
 * The role the line belongs to. Stepping into another role slides the chips
 * past each other; within a role it stays still. The chips overlap in one
 * fixed slot, so nothing else on the desk moves.
 */
function RoleChip({ roleId, name, direction }: { roleId: string; name: string; direction: 1 | -1 }) {
  return (
    <span className="dt-desk-role-slot">
      <AnimatePresence initial={false} custom={direction}>
        <motion.span
          key={roleId}
          className="dt-desk-role"
          custom={direction}
          variants={chipSlide}
          initial="enter"
          animate="center"
          exit="exit"
          transition={CHIP_SPRING}
        >
          {name}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** The script, as big as it can be while the whole line fits the box (script-fit.ts). */
function ScriptLine({ text }: { text: string | undefined }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useScriptFit(ref, text ?? "")
  return (
    <p className="dt-desk-line" ref={ref}>
      {text ? text : <span className="dt-desk-line-empty">(No script for this line. Watch the original.)</span>}
    </p>
  )
}

/**
 * Sizes the script before it's painted, and again when the box changes
 * width or the font finishes loading. A line too long to fit even at the
 * floor size scrolls instead of being cut off.
 */
function useScriptFit(ref: RefObject<HTMLElement | null>, text: string): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.overflowY = ""
      const px = fitFontSize(
        (size) => {
          el.style.fontSize = `${size}px`
          return contentFits(el)
        },
        SCRIPT_MAX_PX,
        scriptMinPx(el.clientWidth),
      )
      el.style.fontSize = `${px}px`
      if (!contentFits(el)) el.style.overflowY = "auto"
    }
    fit()
    let live = true
    void document.fonts.ready.then(() => {
      if (live) fit()
    })
    // The box's size never depends on the text (on desktop its height is
    // fixed; on a phone it takes the room the desk has left), so a change of
    // size is the only thing besides the text that changes the fit.
    let width = el.clientWidth
    let height = el.clientHeight
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width && el.clientHeight === height) return
      width = el.clientWidth
      height = el.clientHeight
      fit()
    })
    observer.observe(el)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [ref, text])
}

function clipRange(clip: SceneClip): TimeRange {
  return { start: msToSeconds(clip.startMs), end: msToSeconds(clip.endMs) }
}

function micErrorText(e: unknown): string {
  if (e instanceof DOMException && e.name === "NotAllowedError") {
    return "Microphone access is blocked. Allow it from the address bar, then try again."
  }
  if (e instanceof DOMException && e.name === "NotFoundError") return "No microphone found."
  return `Couldn't record: ${errorText(e)}`
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
