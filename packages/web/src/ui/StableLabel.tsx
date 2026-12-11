/**
 * Text that switches between a few labels ("Play" / "Pause") without
 * changing its width: every label is laid out in the same spot and only the
 * current one shows, so the button around it never resizes and nothing next
 * to it shifts.
 */
export function StableLabel<T extends string>({ current, labels }: { current: T; labels: readonly T[] }) {
  return (
    <span className="dt-stable-label">
      {labels.map((label) => (
        <span key={label} aria-hidden={label === current ? undefined : true} className={label === current ? undefined : "is-hidden"}>
          {label}
        </span>
      ))}
    </span>
  )
}
