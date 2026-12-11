/**
 * The scene editor, separate from the multiplayer game. The flow:
 *
 * 1. Drop a video, and the scene makes itself in the browser: voices split,
 *    script written, and a role per speaker (auto/auto-scene.ts). Or drop an
 *    existing .dubbl file to keep editing it.
 * 2. Name the scene. 3. Adjust its roles.
 * 4. Watch the video with the whole scene's timeline under it. Drag across
 *    the timeline where someone speaks to mark a line; the video scrubs
 *    along. 5-6. Fine-tune it by dragging its edges or typing its times in
 *    the line editor, right under the timeline. 7. Pick its role and type
 *    its line. 8. Click it again to deselect.
 * 9. Lock lines you're done with: they can't be selected, and you can draw
 *    new lines over them. 10. Or add a line at the playhead from the list.
 * 11. Trim the scene to a part of itself: the video and stems are cut, and
 *    the lines move with them (trim-model.ts). The file opened is untouched.
 *
 * Then export a.dubbl to host with, at a video quality (the video's own, or
 * lower): the video is made smaller only then, so the editor keeps the best
 * copy. A line can be played, with or without its voice, to check its edges.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  DEFAULT_VIDEO_QUALITY,
  defaultThumbnailMs,
  DUBBL_EXTENSION,
  msToSeconds,
  newSceneId,
  oneLine,
  P2P_DELIVERY,
  qualityOf,
  secondsToMs,
  sceneSourceTitle,
  sortClips,
  TEXT_LIMITS,
  typingText,
  VIDEO_QUALITIES,
  VIDEO_QUALITY_IDS,
  voiceAround,
  type SceneClip,
  type SceneRole,
  type VideoQualityId,
} from "@dubbltake/shared"
import { analytics, setPlace } from "../analytics"
import { useTrackOnMount } from "../analytics/hooks"
import { ScenePlayer, type AudioLayer } from "../audio/scene-player"
import { fileBaseName } from "../files/file-name"
import { saveDubbl } from "../files/save-file"
import { Button, Icon } from "../ui"
import { clampClip, newClipRange } from "./clip-bounds"
import { detectSpeech, mixToMono } from "./detect-speech"
import { compressVideo, readVideoSource } from "./convert-media"
import { ExportQuality } from "./ExportQuality"
import { describeExportProblems, findExportProblems, hasExportProblems, type ClipProblem } from "./export-problems"
import { ImportPanel } from "./ImportPanel"
import { IntervalEditor, type PlayKind } from "./IntervalEditor"
import { IntervalList } from "./IntervalList"
import { exportDubbl, loadDubblFile, loadNewScene, trimScene, type LocalScene } from "./load-scene"
import { RightsPanel } from "./RightsPanel"
import { draftFrom, finishRights, type RightsDraft } from "./rights"
import { RoleBar } from "./RoleBar"
import { SceneTimeline } from "./SceneTimeline"
import { captureThumbnail } from "./thumbnail"
import { formatTime } from "./timeline-model"
import { useSpaceToPlay, isTypingIn } from "./space-to-play"
import { ExportToast, type ExportStatus } from "./ExportToast"
import { TrimBar } from "./TrimBar"
import { describeTrimEffect, initialTrim, isWholeVideo, trimLength, trimLines, trimProblem, trimThumbnailMs, type TrimRange } from "./trim-model"
import "./editor.css"

type Activity = { kind: "idle" } | { kind: "playing"; label: string }

/** Role colours, in role order: the same family as the avatars (8 distinct roles). */
const ROLE_COLORS = ["#ffd166", "#06d6a0", "#ff8fa3", "#8ecdf8", "#c9a7ff", "#ffb470", "#b8e986", "#f5a6e6"]
const NO_ROLE_COLOR = "#a8aec2"
/** A line added from the list is this long, to be adjusted. */
const ADDED_LINE_MS = 2000
const HIGHEST_QUALITY = VIDEO_QUALITY_IDS[VIDEO_QUALITY_IDS.length - 1]

export function Editor() {
  const [scene, setScene] = useState<LocalScene | null>(null)
  const [loading, setLoading] = useState(false)
  /** Whether the open scene started from the automatic scene maker, for analytics. */
  const [autoMade, setAutoMade] = useState(false)
  useTrackOnMount("editor_opened")
  useEffect(() => setPlace("editor"), [])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [title, setTitle] = useState("")
  /** The film or show it's cut from (SceneManifest.source), also its rights record's title. */
  const [source, setSource] = useState("")
  const [roles, setRoles] = useState<SceneRole[]>([])
  const [clips, setClips] = useState<SceneClip[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set())
  const [activity, setActivity] = useState<Activity>({ kind: "idle" })
  const [videoPlaying, setVideoPlaying] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<ExportStatus | null>(null)
  const dismissExportStatus = useCallback(() => setExportStatus(null), [])
  const [quality, setQuality] = useState<VideoQualityId>(DEFAULT_VIDEO_QUALITY)
  /** The best the loaded video already is: export never scales up, so nothing above it can be picked. */
  const [maxQuality, setMaxQuality] = useState<VideoQualityId>(HIGHEST_QUALITY)
  const [exportTried, setExportTried] = useState(false)
  const [rights, setRights] = useState<RightsDraft>(() => draftFrom(undefined))
  /** Where the thumbnail is taken from: the opened scene's, or 1 second in. */
  const [thumbnailMs, setThumbnailMs] = useState(0)
  const [focusRoleId, setFocusRoleId] = useState<string | null>(null)
  /** The part to keep while the trim panel is open; null when it's closed. */
  const [trimDraft, setTrimDraft] = useState<TrimRange | null>(null)
  /** How far a trim being applied has got (0 to 1); null when none is. */
  const [trimming, setTrimming] = useState<number | null>(null)
  /** The role the last new line got, so a run of lines by one character needs no picking. */
  const lastRoleRef = useRef<string | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const playerRef = useRef<ScenePlayer | null>(null)

  function getCtx(): AudioContext {
    if (!ctxRef.current) ctxRef.current = new AudioContext({ latencyHint: "interactive" })
    return ctxRef.current
  }
  /** The element the player drives, so a new one (another scene) gets a new player. */
  const playerVideoRef = useRef<HTMLVideoElement | null>(null)
  function getPlayer(): ScenePlayer {
    const video = videoRef.current!
    if (!playerRef.current || playerVideoRef.current !== video) {
      playerRef.current?.stop()
      playerRef.current = new ScenePlayer(getCtx(), video)
      playerVideoRef.current = video
    }
    return playerRef.current
  }

  useEffect(
    () => () => {
      playerRef.current?.stop()
      void ctxRef.current?.close()
      playerRef.current = ctxRef.current = null
    },
    [],
  )
  useEffect(
    () => () => {
      if (scene) URL.revokeObjectURL(scene.videoUrl)
    },
    [scene],
  )

  // The video's own soundtrack, decoded so a line plays through Web Audio,
  // which starts and stops on the exact sample (the video element can only
  // be stopped a frame or so late). Until it's ready, or if the browser
  // can't decode it, lines play through the video element.
  const [originalAudio, setOriginalAudio] = useState<{ scene: LocalScene; buffer: AudioBuffer } | null>(null)
  useEffect(() => {
    if (!scene) return
    let current = true
    getCtx()
      .decodeAudioData(scene.media.original.bytes.slice().buffer)
      .then((buffer) => current && setOriginalAudio({ scene, buffer }))
      .catch(() => {})
    return () => {
      current = false
    }
    // getCtx only reads a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene])

  /** A line or the scene is playing: Stop ends it. */
  const playing = activity.kind !== "idle"
  /** A trim is being applied: the scene is about to be replaced. */
  const trimRunning = trimming !== null
  /** Times, playback and the timeline are locked while either runs. */
  const busy = playing || trimRunning
  /** The scene and its lines as they are now, for a trim that finishes later. */
  const latest = useRef({ scene, clips, locked, thumbnailMs })
  useEffect(() => {
    latest.current = { scene, clips, locked, thumbnailMs }
  })
  const durationMs = scene?.media.original.durationMs ?? 0
  const selected = clips.find((c) => c.id === selectedId) ?? null
  const selectedNumber = selected ? clips.indexOf(selected) + 1 : 0

  const colorFor = useCallback(
    (roleId: string) => {
      const i = roles.findIndex((r) => r.id === roleId)
      return i < 0 ? NO_ROLE_COLOR : ROLE_COLORS[i % ROLE_COLORS.length]
    },
    [roles],
  )

  const exportProblems = useMemo(() => findExportProblems({ title, roles, clips, durationMs }), [title, roles, clips, durationMs])
  const clipProblems = useMemo(() => {
    const byClip = new Map<string, ClipProblem[]>()
    for (const p of exportProblems.clips) byClip.set(p.clipId, [...(byClip.get(p.clipId) ?? []), p])
    return byClip
  }, [exportProblems])

  const now = useCallback(() => (videoRef.current ? videoRef.current.currentTime * 1000 : 0), [])

  const clearRoleFocus = useCallback(() => setFocusRoleId(null), [])

  // --- Loading ---

  /** Opens a scene. A `draft` (from the automatic scene maker) gives a new scene its roles and lines. */
  async function load(task: () => Promise<LocalScene>, draft?: { roles: SceneRole[]; clips: SceneClip[]; summary: string }) {
    setLoading(true)
    setLoadError(null)
    try {
      const loaded = await task()
      // Every scene starts at the quality its video already is, and nothing above it can be picked:
      // exporting can't make it better, and an opened scene exported unchanged is never re-encoded.
      const source = await readVideoSource(loaded.media.original.bytes).catch(() => null)
      const ceiling = source ? qualityOf(source, P2P_DELIVERY) : HIGHEST_QUALITY
      setMaxQuality(ceiling)
      setQuality(source ? ceiling : DEFAULT_VIDEO_QUALITY)
      // The video is measured again on load, so a clip that fitted the saved
      // duration can now run a few ms past the end. Trim it, or export fails.
      const loadedClips = (draft?.clips ?? loaded.manifest?.clips ?? []).map((c) => clampClip(c, loaded.media.original.durationMs))
      setScene(loaded)
      setAutoMade(draft !== undefined)
      // Older scenes may have longer names than the editor now allows: cut them to fit (text.ts).
      setTitle(oneLine(loaded.title, TEXT_LIMITS.sceneTitle))
      setSource(loaded.manifest ? oneLine(sceneSourceTitle(loaded.manifest), TEXT_LIMITS.sourceTitle) : "")
      setRoles((draft?.roles ?? loaded.manifest?.roles ?? []).map((r) => ({ ...r, name: oneLine(r.name, TEXT_LIMITS.roleName) })))
      setClips(sortClips(loadedClips))
      setRights(draftFrom(loaded.manifest?.rights))
      setThumbnailMs(loaded.manifest?.thumbnail?.atMs ?? defaultThumbnailMs(loaded.media.original.durationMs))
      setSelectedId(null)
      // Nothing has the cursor in a freshly opened scene, so keys go to the shortcuts, not a field.
      setFocusRoleId(null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      setLocked(new Set())
      setTrimDraft(null)
      setExportStatus(null)
      setExportTried(false)
      setMessage(draft ? draft.summary : loaded.manifest ? `Opened "${loaded.title}" with ${loadedClips.length} lines.` : null)
      lastRoleRef.current = null
    } catch (e) {
      setLoadError(errorText(e))
    } finally {
      setLoading(false)
    }
  }

  function closeScene() {
    stop()
    setScene(null)
    setMessage(null)
  }

  // --- Video ---

  /** Shows `ms` in the video. Ignored while a line plays, which drives the video itself. */
  const seek = useCallback(
    (ms: number) => {
      const video = videoRef.current
      if (!video || busy) return
      if (!video.paused) video.pause()
      video.currentTime = ms / 1000
    },
    [busy],
  )

  function togglePlay() {
    const video = videoRef.current
    if (!video || busy) return
    if (video.paused) {
      if (video.ended || video.currentTime >= video.duration - 0.05) video.currentTime = 0
      video.muted = false
      void video.play()
    } else video.pause()
  }

  // --- Roles and lines ---

  function addRole() {
    const role = { id: newSceneId("r"), name: `Role ${roles.length + 1}` }
    setRoles([...roles, role])
    setFocusRoleId(role.id)
  }

  /** The role a new line gets: the last one used, else the first, creating one if there are none. */
  function roleForNewLine(): { roleId: string; roles: SceneRole[] } {
    const last = roles.find((r) => r.id === lastRoleRef.current)
    if (last) return { roleId: last.id, roles }
    if (roles[0]) return { roleId: roles[0].id, roles }
    const role = { id: newSceneId("r"), name: "Role 1" }
    return { roleId: role.id, roles: [role] }
  }

  function addLine(range: { startMs: number; endMs: number }) {
    const { roleId, roles: nextRoles } = roleForNewLine()
    const clip: SceneClip = { id: newSceneId("c"), roleId, ...range, line: "" }
    setRoles(nextRoles)
    setClips(sortClips([...clips, clip]))
    setSelectedId(clip.id)
  }

  function updateLine(clip: SceneClip) {
    const clamped = clampClip(clip, durationMs)
    if (clamped.roleId !== selected?.roleId) lastRoleRef.current = clamped.roleId
    setClips((prev) => sortClips(prev.map((c) => (c.id === clamped.id ? clamped : c))))
  }

  function deleteLine(id: string) {
    setClips(clips.filter((c) => c.id !== id))
    setLocked(withoutItem(locked, id))
    if (selectedId === id) setSelectedId(null)
  }

  function toggleLine(id: string) {
    if (locked.has(id)) return
    setSelectedId((current) => (current === id ? null : id))
  }

  function lockLine(id: string, lock: boolean) {
    setLocked(lock ? new Set(locked).add(id) : withoutItem(locked, id))
    if (lock && selectedId === id) setSelectedId(null)
  }

  function detectLines() {
    if (!scene) return
    const voice = scene.voice
    const channels = Array.from({ length: voice.numberOfChannels }, (_, i) => voice.getChannelData(i))
    const { roleId, roles: nextRoles } = roleForNewLine()
    const found = detectSpeech(mixToMono(channels), voice.sampleRate)
      .map((line) => clampClip({ id: newSceneId("c"), roleId, startMs: secondsToMs(line.start), endMs: secondsToMs(line.end), line: "" }, durationMs))
      .filter((c) => c.endMs > c.startMs)
    setRoles(nextRoles)
    setClips(sortClips([...clips, ...found]))
    setMessage(`Found ${found.length} lines in the voices. Check their times, then set roles and lines.`)
  }

  async function exportScene() {
    if (!scene) return
    setExportTried(true)
    if (hasExportProblems(exportProblems)) {
      setExportStatus(null)
      return
    }
    const finished = finishRights(rights, source)
    if (finished.problem) {
      setExportStatus({ kind: "failed", text: finished.problem })
      return
    }
    setExportStatus({ kind: "working", text: "Preparing the video..." })
    try {
      // From the full-quality video, before export makes it smaller.
      const thumbnail = { ...(await captureThumbnail(scene.videoUrl, thumbnailMs)), atMs: thumbnailMs }
      // Everything typed goes out as clean one-line text (text.ts), whatever was pasted in.
      const clean = {
        title: oneLine(title, TEXT_LIMITS.sceneTitle),
        source: oneLine(source, TEXT_LIMITS.sourceTitle),
        roles: roles.map((r) => ({ ...r, name: oneLine(r.name, TEXT_LIMITS.roleName) })),
        clips: clips.map((c) => ({ ...c, line: oneLine(c.line, TEXT_LIMITS.line) })),
      }
      setTitle(clean.title)
      setSource(clean.source)
      setRoles(clean.roles)
      setClips(clean.clips)
      const video = await compressVideo(scene.media.original.bytes, VIDEO_QUALITIES[quality], (done) =>
        setExportStatus({ kind: "working", text: `Preparing the video... ${Math.round(done * 100)}%` }),
      )
      setExportStatus({ kind: "working", text: "Packing..." })
      const { bytes } = await exportDubbl(scene, { ...clean, rights: finished.rights, thumbnail }, video.bytes)
      const fileName = saveDubbl(bytes, fileBaseName(clean.title, scene.id))
      setExportStatus({ kind: "saved", text: `Saved ${fileName}` })
      analytics.track("scene_saved", { auto_maker: autoMade, roles: clean.roles.length, lines: clean.clips.length })
    } catch (e) {
      setExportStatus({ kind: "failed", text: `Can't export: ${errorText(e)}` })
    }
  }

  // --- Trimming ---

  /**
   * Cuts the open scene to the trim panel's range: a new video and stems, the
   * lines moved to the new start (those outside it dropped) and the thumbnail
   * kept if its frame is.
   */
  async function applyTrim() {
    if (!scene || !trimDraft) return
    const range = trimDraft
    stop()
    videoRef.current?.pause()
    setTrimming(0)
    try {
      const trimmed = await trimScene(scene, range, getCtx(), (done) => setTrimming(done))
      // The scene was closed or replaced while trimming: drop the result.
      if (latest.current.scene !== scene) {
        URL.revokeObjectURL(trimmed.videoUrl)
        return
      }
      // The lines as they are now, so any edited while trimming are kept.
      const { clips, locked, thumbnailMs } = latest.current
      const length = trimmed.media.original.durationMs
      const { clips: kept, dropped } = trimLines(clips, range)
      const fitted = kept.map((c) => clampClip(c, length))
      const keptIds = new Set(fitted.map((c) => c.id))
      // The cut video is a new encode, so what export can offer may have changed.
      const videoSource = await readVideoSource(trimmed.media.original.bytes).catch(() => null)
      const ceiling = videoSource ? qualityOf(videoSource, P2P_DELIVERY) : HIGHEST_QUALITY
      setMaxQuality(ceiling)
      setQuality((q) => (VIDEO_QUALITY_IDS.indexOf(q) > VIDEO_QUALITY_IDS.indexOf(ceiling) ? ceiling : q))
      setScene(trimmed)
      setClips(sortClips(fitted))
      setLocked(new Set([...locked].filter((id) => keptIds.has(id))))
      setSelectedId(null)
      // The cut video can run a few frames short of the range, like the lines.
      setThumbnailMs(Math.min(trimThumbnailMs(thumbnailMs, range), length))
      setTrimDraft(null)
      setExportStatus(null)
      setMessage(`Trimmed to ${formatTime(trimLength(range))}.${dropped ? ` Removed ${dropped} ${dropped === 1 ? "line" : "lines"} outside it.` : ""}`)
    } catch (e) {
      setMessage(`Couldn't trim the scene: ${errorText(e)}`)
    } finally {
      setTrimming(null)
    }
  }

  // --- Trying lines out ---

  const noVoiceLayer = (): AudioLayer => ({ buffer: scene!.noVoice, sceneOffset: 0 })

  async function playRange(label: string, range: { start: number; end: number }, layers: AudioLayer[], videoAudio = false) {
    videoRef.current?.pause()
    setActivity({ kind: "playing", label })
    try {
      const playback = await getPlayer().play(range, layers, { videoAudio })
      // Park the picture and playhead exactly on the line's end, not a frame past it.
      if ((await playback.finished) === "ended" && videoRef.current) videoRef.current.currentTime = range.end
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setActivity({ kind: "idle" })
    }
  }

  function play(kind: PlayKind) {
    if (!selected) return
    const range = { start: msToSeconds(selected.startMs), end: msToSeconds(selected.endMs) }
    if (kind === "original") {
      const audio = originalAudio?.scene === scene ? originalAudio.buffer : null
      if (audio) void playRange("Line", range, [{ buffer: audio, sceneOffset: 0 }])
      else void playRange("Line", range, [], true)
    }
    if (kind === "noVoice") void playRange("Without the voice", range, [noVoiceLayer()])
  }

  /**
   * The whole scene (from the playhead) with every line silent: whatever is
   * still heard between lines is a voice that leaked outside them.
   */
  function playGaps() {
    if (!scene) return
    const { start, end } = fromPlayhead()
    const gaps = voiceAround(
      end,
      clips.map((c) => ({ startSec: msToSeconds(c.startMs), endSec: msToSeconds(c.endMs) })),
    )
    const audio = originalAudio?.scene === scene ? [originalAudio.buffer] : [scene.voice, scene.noVoice]
    const layers: AudioLayer[] = gaps.flatMap((gap) =>
      audio.map((buffer) => ({ buffer, sceneOffset: 0, from: gap.startSec, to: gap.endSec })),
    )
    void playRange("Gaps only", { start, end }, layers)
  }

  /** The scene with no voices at all (the bed dubs play over), from the playhead. */
  function playNoVoice() {
    if (scene) void playRange("No voices", fromPlayhead(), [noVoiceLayer()])
  }

  /** From the playhead to the end, or the whole scene if the playhead is at the end. */
  function fromPlayhead(): { start: number; end: number } {
    const end = msToSeconds(durationMs)
    const here = msToSeconds(now())
    return { start: here >= end - 0.05 ? 0 : here, end }
  }

  function stop() {
    playerRef.current?.stop()
  }

  // Keyboard: Space plays or pauses (see space-to-play.ts), Escape deselects, Delete removes the selected line.
  useSpaceToPlay(scene !== null, () => (playing ? stop() : togglePlay()))
  const keys = useRef({ deleteLine, selectedId, busy })
  keys.current = { deleteLine, selectedId, busy }
  useEffect(() => {
    if (!scene) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (isTypingIn(target) || target.closest("select")) return
      const k = keys.current
      if (e.key === "Escape") setSelectedId(null)
      else if ((e.key === "Delete" || e.key === "Backspace") && k.selectedId && !k.busy) {
        e.preventDefault()
        k.deleteLine(k.selectedId)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [scene])

  // --- Render ---

  if (!scene) {
    return (
      <ImportPanel
        error={loadError}
        loading={loading}
        onAutoReady={(draft, name) => void load(() => loadNewScene(draft.media, name, getCtx()), draft)}
        onOpenDubbl={(file) => void load(() => loadDubblFile(file, getCtx()))}
      />
    )
  }

  const counts = new Map<string, number>()
  for (const clip of clips) counts.set(clip.roleId, (counts.get(clip.roleId) ?? 0) + 1)
  const flagged = new Set(exportProblems.clips.map((p) => p.clipId))
  const problemsShown = exportTried && hasExportProblems(exportProblems)

  return (
    <div className="ed">
      <header className="ed-top">
        {/* As the game shows it: the film it's from in a small line over the scene's name. */}
        <span className="ed-titles">
          <input
            className="ed-source"
            type="text"
            value={source}
            maxLength={TEXT_LIMITS.sourceTitle}
            placeholder="Source title: the film or show it's from (optional)"
            aria-label="Source title"
            title="The film or show the scene is cut from. Shown over the scene's name in the game."
            onChange={(e) => setSource(typingText(e.target.value, TEXT_LIMITS.sourceTitle))}
            onBlur={() => setSource(oneLine(source, TEXT_LIMITS.sourceTitle))}
          />
          <input
            className="ed-name"
            type="text"
            value={title}
            maxLength={TEXT_LIMITS.sceneTitle}
            placeholder="Name your scene"
            aria-label="Scene name"
            title="Just the scene. The film it's from goes in Source title, above."
            aria-invalid={!title.trim()}
            onChange={(e) => setTitle(typingText(e.target.value, TEXT_LIMITS.sceneTitle))}
            onBlur={() => setTitle(oneLine(title, TEXT_LIMITS.sceneTitle))}
          />
        </span>
        <span className="ed-top-actions">
          <Button variant="ghost" size="sm" onClick={closeScene} disabled={trimRunning} title="Start a different scene">
            New
          </Button>
          <Button variant="mint" size="md" icon="download" onClick={() => void exportScene()} disabled={exportStatus?.kind === "working" || trimRunning}>
            Export {DUBBL_EXTENSION}
          </Button>
        </span>
      </header>
      <ExportToast status={exportStatus} onDismiss={dismissExportStatus} />
      <ExportQuality value={quality} max={maxQuality} onChange={setQuality} disabled={exportStatus?.kind === "working"} />
      {problemsShown && (
        <div className="ed-problems" role="alert">
          <strong>Fix these, then export again:</strong>
          <ul>
            {describeExportProblems(exportProblems, clips, roles).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}

      <RoleBar
        roles={roles}
        colorFor={colorFor}
        counts={counts}
        focusId={focusRoleId}
        onFocused={clearRoleFocus}
        onAdd={addRole}
        onRename={(id, name) => setRoles(roles.map((r) => (r.id === id ? { ...r, name } : r)))}
        onRenameDone={(id) => setRoles(roles.map((r) => (r.id === id ? { ...r, name: oneLine(r.name, TEXT_LIMITS.roleName) } : r)))}
        onDelete={(id) => setRoles(roles.filter((r) => r.id !== id))}
      />

      <div className="ed-stage">
        <div className="ed-screen">
          <video
            ref={videoRef}
            src={scene.videoUrl}
            className="ed-video"
            playsInline
            onPlay={() => setVideoPlaying(true)}
            onPause={() => setVideoPlaying(false)}
            onEnded={() => setVideoPlaying(false)}
            onClick={togglePlay}
          />
          {activity.kind === "playing" && (
            <div className="ed-screen-badge">
              <Icon name="play" size={16} /> {activity.label}
            </div>
          )}
        </div>
        <IntervalList
          clips={clips}
          roles={roles}
          colorFor={colorFor}
          selectedId={selectedId}
          locked={locked}
          flagged={problemsShown ? flagged : new Set()}
          onToggle={toggleLine}
          onLock={lockLine}
          onAdd={() => addLine(newClipRange(now(), ADDED_LINE_MS, durationMs))}
          onDetect={detectLines}
        />
      </div>

      <div className="ed-transport">
        {playing ? (
          <Button variant="red" size="sm" icon="stop" onClick={stop}>
            Stop
          </Button>
        ) : (
          <Button variant="mint" size="sm" icon={videoPlaying ? "pause" : "play"} onClick={togglePlay} disabled={trimRunning}>
            {videoPlaying ? "Pause" : "Play"}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          icon="wave"
          disabled={busy || clips.length === 0}
          onClick={playGaps}
          title="Play the scene with every line silent, to hear any voice left outside your lines"
        >
          Play gaps
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon="mute"
          disabled={busy}
          onClick={playNoVoice}
          title="Play the scene without any voices: the music and sound the dubs go over"
        >
          No voices
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon="trim"
          disabled={busy || trimDraft !== null}
          onClick={() => setTrimDraft(initialTrim(durationMs))}
          title="Cut the scene down to part of its video"
        >
          Trim
        </Button>
        <Clock now={now} durationMs={durationMs} />
        {message && <span className="ed-message">{message}</span>}
        <span className="ed-hint">Space to play, Esc to deselect</span>
      </div>

      {trimDraft && (
        <TrimPanel
          durationMs={durationMs}
          value={trimDraft}
          effect={describeTrimEffect(trimLines(clips, trimDraft))}
          progress={trimming}
          disabled={activity.kind !== "idle"}
          onChange={setTrimDraft}
          onSeek={seek}
          now={now}
          onApply={() => void applyTrim()}
          onCancel={() => setTrimDraft(null)}
        />
      )}

      <SceneTimeline
        durationMs={durationMs}
        clips={clips}
        roles={roles}
        colorFor={colorFor}
        selectedId={selectedId}
        locked={locked}
        voice={scene.voice}
        now={now}
        disabled={busy}
        onSeek={seek}
        onCreate={addLine}
        onToggle={toggleLine}
        onDeselect={() => setSelectedId(null)}
        onChange={updateLine}
        thumbnailMs={thumbnailMs}
        videoUrl={scene.videoUrl}
        onPlaceThumbnail={(ms) => {
          setThumbnailMs(ms)
          setMessage(`Thumbnail set to the frame at ${formatTime(ms)}.`)
        }}
      />

      <IntervalEditor
        clip={selected}
        number={selectedNumber}
        roles={roles}
        colorFor={colorFor}
        durationMs={durationMs}
        voice={scene.voice}
        now={now}
        onSeek={seek}
        problems={selected ? (clipProblems.get(selected.id) ?? []) : []}
        busy={busy}
        onChange={updateLine}
        onDelete={deleteLine}
        onDeselect={() => setSelectedId(null)}
        onSetFromPlayhead={(edge) => selected && updateLine({ ...selected, [edge]: Math.round(now()) })}
        onPlay={play}
      />

      <RightsPanel value={rights} onChange={setRights} disabled={exportStatus?.kind === "working"} />
    </div>
  )
}

/** Trimming an open scene: pick the part to keep, see what happens to the lines, then trim. */
function TrimPanel({
  durationMs,
  value,
  effect,
  progress,
  disabled,
  onChange,
  onSeek,
  now,
  onApply,
  onCancel,
}: {
  durationMs: number
  value: TrimRange
  /** What the trim does to the lines (describeTrimEffect). */
  effect: string
  /** How far the trim being applied has got, or null. */
  progress: number | null
  disabled: boolean
  onChange: (range: TrimRange) => void
  onSeek: (ms: number) => void
  now: () => number
  onApply: () => void
  onCancel: () => void
}) {
  const working = progress !== null
  const whole = isWholeVideo(value, durationMs)
  const problem = whole ? null : trimProblem(value, durationMs)
  return (
    <section className="ed-trim-panel" aria-label="Trim the scene">
      <div className="ed-trim-panel-head">
        <span className="ed-trim-panel-title">
          <Icon name="trim" size={18} /> Trim the scene
        </span>
        <span className="ed-trim-panel-note">
          {working
            ? `Trimming... ${Math.round(progress * 100)}%`
            : `Only the part you keep is saved. ${effect || "Every line is kept."} A trim can't be undone.`}
        </span>
      </div>
      <TrimBar durationMs={durationMs} value={value} onChange={onChange} onSeek={onSeek} now={now} disabled={disabled || working} />
      <div className="ed-trim-panel-actions">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={working}>
          Cancel
        </Button>
        <Button variant="mint" size="sm" icon="trim" onClick={onApply} disabled={disabled || working || whole || problem !== null} title={whole ? "Move a handle to choose the part to keep" : (problem ?? undefined)}>
          Trim scene
        </Button>
      </div>
    </section>
  )
}

/** The playhead's time, updated every frame without re-rendering the editor. */
function Clock({ now, durationMs }: { now: () => number; durationMs: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      if (ref.current) ref.current.textContent = formatTime(now())
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [now])
  return (
    <span className="ed-clock">
      <span ref={ref}>{formatTime(0)}</span>
      <span className="ed-muted"> / {formatTime(durationMs)}</span>
    </span>
  )
}

function withoutItem(set: ReadonlySet<string>, item: string): ReadonlySet<string> {
  const copy = new Set(set)
  copy.delete(item)
  return copy
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

