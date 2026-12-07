import { AnimatePresence, motion } from "motion/react"
import { useEffect, useRef, useState } from "react"

/** Fits the shared Reaction type: anything with a unique id and an emoji. */
export interface FloatingReaction {
  id: number | string
  emoji: string
}

interface Floater {
  key: string
  emoji: string
  /** Start position across the stage, in %. */
  x: number
  /** Sideways wobble, in px. */
  drift: number
  rotate: number
  size: number
  /** How far it floats, in px: most of the stage's height when it was sent. */
  rise: number
}

const MAX_FLOATERS = 40
/**
 * Lifetime of one reaction. Long, so the rise is slow: over twice the old
 * 4.4s for the same distance, and with the gentler ease below it leaves the
 * bottom at under a third of its old speed.
 */
const FLOAT_S = 9.5
/**
 * Close to linear, easing out only a little: a slow, steady drift up, with
 * no fast launch at the start and no speeding up at the end.
 */
const RISE_EASE = [0.3, 0.45, 0.55, 1] as const
/**
 * Opacity over the lifetime: in quickly, fading from early on, faint for
 * most of the rise, gone a little past halfway.
 */
const OPACITY = { values: [0, 1, 0.3, 0], times: [0, 0.05, 0.28, 0.6] }

/**
 * Emoji reactions floating up from the bottom of the stage, like a video
 * call. Pass the latest reactions; each new id floats once. Reactions
 * already in the list when this mounts don't float, so re-joining doesn't
 * replay them.
 */
export function FloatingReactions({ reactions }: { reactions: readonly FloatingReaction[] }) {
  const seen = useRef<Set<string> | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [floaters, setFloaters] = useState<Floater[]>([])

  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(reactions.map((r) => String(r.id)))
      return
    }
    const fresh = reactions.filter((r) => !seen.current!.has(String(r.id)))
    if (fresh.length === 0) return
    for (const r of fresh) seen.current.add(String(r.id))
    const rise = (box.current?.clientHeight ?? 480) * 0.8
    setFloaters((current) =>
      [
        ...current,
        ...fresh.map((r) => ({
          key: String(r.id),
          emoji: r.emoji,
          x: 8 + Math.random() * 84,
          drift: (Math.random() - 0.5) * 70,
          rotate: (Math.random() - 0.5) * 40,
          size: 36 + Math.random() * 18,
          rise,
        })),
      ].slice(-MAX_FLOATERS),
    )
  }, [reactions])

  const remove = (key: string) => setFloaters((current) => current.filter((f) => f.key !== key))

  return (
    <div className="dt-reactions" ref={box} aria-hidden="true">
      <AnimatePresence>
        {floaters.map((f) => (
          <motion.span
            key={f.key}
            className="dt-reaction"
            style={{ left: `${f.x}%`, fontSize: f.size }}
            initial={{ y: 0, x: 0, opacity: 0, scale: 0.4, rotate: 0 }}
            animate={{
              y: -f.rise,
              x: [0, f.drift, -f.drift * 0.4, f.drift * 0.7],
              opacity: OPACITY.values,
              scale: [0.4, 1.05, 1],
              rotate: [0, f.rotate, -f.rotate * 0.5, f.rotate * 0.3],
            }}
            transition={{
              // A slow, steady rise over the whole lifetime: no speeding up at the end.
              y: { duration: FLOAT_S, ease: RISE_EASE },
              x: { duration: FLOAT_S, ease: "easeInOut" },
              rotate: { duration: FLOAT_S, ease: "easeInOut" },
              scale: { duration: 0.35, ease: "easeOut" },
              // Fading almost from the start, and gone well before the rise ends.
              opacity: { duration: FLOAT_S, ease: "easeOut", times: OPACITY.times },
            }}
            onAnimationComplete={() => remove(f.key)}
          >
            {f.emoji}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  )
}
