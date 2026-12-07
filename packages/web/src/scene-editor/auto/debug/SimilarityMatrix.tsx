/**
 * The voice-print similarity of every pair of lines, as a heat map. Lines
 * are ordered by the speaker they ended up with, then by time, so a good
 * result shows bright blocks on the diagonal. Cells at or above the
 * "same speaker" threshold are outlined.
 */

interface SimilarityMatrixProps {
  similarity: (number | null)[][]
  /** Final speaker per line. */
  speakers: number[]
  colorOf: (speaker: number) => string
  threshold: number
  selected: number | null
  onSelect: (line: number) => void
}

/** Above this many lines, values aren't written in the cells. */
const MAX_LABELLED = 24

export function SimilarityMatrix({ similarity, speakers, colorOf, threshold, selected, onSelect }: SimilarityMatrixProps) {
  const order = similarity.map((_, i) => i).sort((a, b) => speakers[a] - speakers[b] || a - b)
  const n = order.length
  if (n === 0) return <p className="ed-muted">No lines.</p>
  const cell = Math.max(10, Math.min(36, Math.floor(640 / n)))
  const labelled = n <= MAX_LABELLED

  return (
    <div className="adb-matrix-wrap">
      <div className="adb-matrix" style={{ gridTemplateColumns: `44px repeat(${n}, ${cell}px)`, gridAutoRows: `${cell}px` }}>
        <span />
        {order.map((j) => (
          <button key={`c${j}`} type="button" className="adb-matrix-head" style={{ borderBottomColor: colorOf(speakers[j]) }} onClick={() => onSelect(j)}>
            {cell >= 18 ? j + 1 : ""}
          </button>
        ))}
        {order.map((i) => (
          <Row key={i} i={i} order={order} similarity={similarity} speakers={speakers} colorOf={colorOf} threshold={threshold} selected={selected} labelled={labelled} onSelect={onSelect} />
        ))}
      </div>
      <p className="ed-muted adb-legend">
        Lines grouped by speaker (coloured edges). Brighter is more alike; outlined cells are at or above the same-speaker threshold ({threshold}). Click a
        number to select that line.
      </p>
    </div>
  )
}

function Row({
  i,
  order,
  similarity,
  speakers,
  colorOf,
  threshold,
  selected,
  labelled,
  onSelect,
}: Omit<SimilarityMatrixProps, "similarity"> & { i: number; order: number[]; similarity: (number | null)[][]; labelled: boolean }) {
  return (
    <>
      <button type="button" className={`adb-matrix-row${selected === i ? " is-selected" : ""}`} style={{ borderRightColor: colorOf(speakers[i]) }} onClick={() => onSelect(i)}>
        #{i + 1}
      </button>
      {order.map((j) => {
        const v = similarity[i][j]
        const hot = v !== null && i !== j && v >= threshold
        return (
          <span
            key={j}
            className={`adb-cell${hot ? " is-hot" : ""}${selected === i || selected === j ? " is-cross" : ""}`}
            style={{ background: v === null ? "transparent" : heat(v) }}
            title={v === null ? `#${i + 1} / #${j + 1}: no voice print` : `#${i + 1} / #${j + 1}: ${v.toFixed(2)}`}
          >
            {labelled && v !== null && i !== j ? v.toFixed(2).replace(/^0/, "").replace(/^-0/, "-") : ""}
          </span>
        )
      })}
    </>
  )
}

/** Similarity (-1 to 1, mostly -0.2 to 0.8) to a dark-to-butter colour. */
function heat(v: number): string {
  const t = Math.max(0, Math.min(1, (v + 0.2) / 1))
  const light = 12 + t * 58
  return `hsl(${220 - t * 175} ${35 + t * 60}% ${light}%)`
}
