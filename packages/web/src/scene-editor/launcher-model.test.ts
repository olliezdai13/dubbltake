import { describe, expect, it } from "vitest"
import { AUTO_STEPS } from "./auto/auto-scene"
import {
  classifyLauncherFile,
  formatElapsed,
  formatFileSize,
  PIPELINE_STAGES,
  prettySceneName,
  SPEAKER_CHOICES,
  speakerSummary,
  stageIndexOf,
  STEP_PRESENTATION,
  stepProgress,
} from "./launcher-model"

describe("launcher-model", () => {
  it("supports Auto plus 1 through 8 speaking roles", () => {
    expect(SPEAKER_CHOICES).toEqual([null, 1, 2, 3, 4, 5, 6, 7, 8])
  })

  it("classifies .dubbl files, videos (by MIME or extension), and unsupported files", () => {
    expect(classifyLauncherFile({ name: "my-scene.dubbl", type: "" })).toBe("dubbl")
    expect(classifyLauncherFile({ name: "MY-SCENE.DUBBL", type: "application/octet-stream" })).toBe("dubbl")
    expect(classifyLauncherFile({ name: "clip.mp4", type: "video/mp4" })).toBe("video")
    expect(classifyLauncherFile({ name: "clip.mkv", type: "" })).toBe("video")
    expect(classifyLauncherFile({ name: "CLIP.MOV", type: "" })).toBe("video")
    expect(classifyLauncherFile({ name: "weird-container", type: "video/webm" })).toBe("video")
    expect(classifyLauncherFile({ name: "voice.mp3", type: "audio/mpeg" })).toBe("unsupported")
    expect(classifyLauncherFile({ name: "poster.png", type: "image/png" })).toBe("unsupported")
    expect(classifyLauncherFile({ name: "notes.txt", type: "text/plain" })).toBe("unsupported")
  })

  it("turns file names into clean default scene names", () => {
    expect(prettySceneName("the-big-sleep_final.mp4")).toBe("the big sleep final")
    expect(prettySceneName("  clip__01.MOV  ".trim())).toBe("clip 01")
  })

  it("maps every AutoStep monotonically through the four plain-English stages", () => {
    let prevStage = 0
    for (const step of AUTO_STEPS) {
      expect(STEP_PRESENTATION[step].label.length).toBeGreaterThan(0)
      const stage = stageIndexOf(step)
      expect(stage).toBeGreaterThanOrEqual(prevStage)
      expect(stage).toBeLessThan(PIPELINE_STAGES.length)
      prevStage = stage
    }
    expect(prevStage).toBe(PIPELINE_STAGES.length - 1)
  })

  it("nests stem encoding into the tail of Removing original voices without resetting progress", () => {
    expect(STEP_PRESENTATION.stems.label).toBe(STEP_PRESENTATION.separate.label)
    expect(stepProgress("separate", 0)).toBe(0)
    expect(stepProgress("separate", 1)).toBeCloseTo(0.9, 5)
    expect(stepProgress("stems", 0)).toBeCloseTo(0.9, 5)
    expect(stepProgress("stems", 0.5)).toBeCloseTo(0.95, 5)
    expect(stepProgress("stems", 1)).toBeCloseTo(1, 5)
    expect(stepProgress("transcribe", 0.4)).toBeCloseTo(0.4, 5)
  })

  it("formats file sizes, elapsed time, and speaker summaries cleanly", () => {
    expect(formatFileSize(512)).toBe("512 B")
    expect(formatFileSize(24_576)).toBe("24 KB")
    expect(formatFileSize(18.4 * 1024 * 1024)).toBe("18.4 MB")
    expect(formatElapsed(0)).toBe("0:00")
    expect(formatElapsed(5)).toBe("0:05")
    expect(formatElapsed(125)).toBe("2:05")
    expect(speakerSummary(null)).toBe("Auto")
    expect(speakerSummary(1)).toBe("1 role")
    expect(speakerSummary(8)).toBe("8 roles")
  })
})
