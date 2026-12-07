import { VIDEO_QUALITIES, VIDEO_QUALITY_IDS, type VideoQualityId } from "@dubbltake/shared"

/** What each quality means, in plain words. A new quality needs its line here. */
const QUALITY_COPY: Record<VideoQualityId, { line: string; warning?: string }> = {
  low: { line: "Loads much faster, but lower video quality." },
  medium: { line: "Loads faster, good video quality." },
  high: {
    line: "Loads much slower, but high video quality.",
    warning: "Slower for everyone: the scene takes longer to reach your friends, and dubs take longer to save. Best for small groups on fast internet.",
  },
}

export interface ExportQualityProps {
  value: VideoQualityId
  onChange: (value: VideoQualityId) => void
  /** The best the scene's video already is: export never scales up, so higher qualities can't be picked. */
  max?: VideoQualityId
  disabled?: boolean
}

/** The export's video quality: Low, Medium or High, with what the picked one means below. */
export function ExportQuality({ value, onChange, max, disabled = false }: ExportQualityProps) {
  const copy = QUALITY_COPY[value]
  const maxIndex = max ? VIDEO_QUALITY_IDS.indexOf(max) : VIDEO_QUALITY_IDS.length - 1
  return (
    <div className="ed-quality">
      <div className="ed-quality-row" role="radiogroup" aria-label="Video quality">
        <span className="ed-quality-label">Quality</span>
        {VIDEO_QUALITY_IDS.map((id, i) => {
          const above = i > maxIndex
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === value}
              className={`ed-quality-opt${id === value ? " is-on" : ""}${above ? " is-above" : ""}`}
              disabled={disabled || above}
              title={above ? `This video isn't sharp enough for ${VIDEO_QUALITIES[id].label}.` : undefined}
              onClick={() => onChange(id)}
            >
              {VIDEO_QUALITIES[id].label}
            </button>
          )
        })}
      </div>
      <p className={`ed-quality-hint${copy.warning ? " is-warning" : ""}`}>
        {copy.line}
        {copy.warning && (
          <>
            {" "}
            {copy.warning}
          </>
        )}
      </p>
    </div>
  )
}
