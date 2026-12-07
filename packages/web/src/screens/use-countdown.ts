import { useEffect, useState } from "react"

/** Whole seconds left until `endsAt` on the clock `now` reads, updated a few times a second. */
export function useCountdown(endsAt: number, now: () => number): number {
  const [left, setLeft] = useState(() => secondsLeft(endsAt, now()))
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(secondsLeft(endsAt, now())), 250)
    return () => window.clearInterval(timer)
  }, [endsAt, now])
  return left
}

function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000))
}
