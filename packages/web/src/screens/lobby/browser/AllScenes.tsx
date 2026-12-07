import { useId, type ReactNode, type RefObject } from "react"
import { Icon } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { isNarrowed, LENGTHS, NO_FILTERS, ROLE_COUNTS, SORTS, type BrowserFilters, type PlayersFilter, type SceneLength, type SceneSort } from "./browser-model"
import { shelfTitle } from "./shelves-model"

/** A search box over a list of scenes. */
export function SceneSearch({ value, onChange, placeholder, inputRef }: { value: string; onChange: (query: string) => void; placeholder: string; inputRef?: RefObject<HTMLInputElement | null> }) {
  return (
    <label className="sb-search">
      <LobbyIcon name="search" size={18} />
      <input
        ref={inputRef}
        className="dt-input sb-search-input"
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="sb-search-clear" aria-label="Clear the search" onClick={() => onChange("")}>
          <LobbyIcon name="plus" size={16} />
        </button>
      )}
    </label>
  )
}

/**
 * All scenes' controls: a search, then quiet text controls, not pills: which
 * scenes (All / Public / Custom), players, length, and the order on the right.
 * Clear shows only while something narrows the list.
 */
export function AllScenesTools({
  filters,
  onChange,
  players,
  count,
  searchRef,
}: {
  filters: BrowserFilters
  onChange: (filters: BrowserFilters) => void
  /** Players in the room: "Good for N players" is offered when in a room. */
  players: number
  count: number
  searchRef: RefObject<HTMLInputElement | null>
}) {
  const id = useId()
  const set = (patch: Partial<BrowserFilters>) => onChange({ ...filters, ...patch })
  return (
    <div className="sb-tools">
      <SceneSearch value={filters.query} onChange={(query) => set({ query })} placeholder={`Search ${count} scenes`} inputRef={searchRef} />
      <div className="sb-filters">
        <span className="sb-seg" role="radiogroup" aria-label="Which scenes">
          {(
            [
              [null, "All"],
              ["public", "Public"],
              ["custom", "Custom"],
            ] as const
          ).map(([value, label]) => (
            <button key={label} type="button" role="radio" aria-checked={filters.source === value} className={`sb-seg-opt${filters.source === value ? " is-on" : ""}`} onClick={() => set({ source: value })}>
              {value === "custom" && <Icon name="custom" size={14} />} {label}
            </button>
          ))}
        </span>
        <QuietSelect
          id={`${id}-players`}
          label="Players"
          value={filters.players === null ? "" : String(filters.players)}
          on={filters.players !== null}
          onChange={(v) => set({ players: v === "" ? null : v === "fit" ? "fit" : (Number(v) as PlayersFilter) })}
          options={[
            ["", "Any players"],
            ...(players >= 1 ? [["fit", shelfTitle("fit", players)] as const] : []),
            ...ROLE_COUNTS.map((n) => [String(n), `${n} roles`] as const),
          ]}
        />
        <QuietSelect
          id={`${id}-length`}
          label="Length"
          value={filters.length ?? ""}
          on={filters.length !== null}
          onChange={(v) => set({ length: v === "" ? null : (v as SceneLength) })}
          options={[["", "Any length"], ...LENGTHS.map((l) => [l.value, `${l.label} (${l.hint.toLowerCase()})`] as const)]}
        />
        {isNarrowed(filters) && (
          <button type="button" className="sb-link sb-clear" onClick={() => onChange({ ...NO_FILTERS, sort: filters.sort })}>
            Clear
          </button>
        )}
        <QuietSelect
          id={`${id}-sort`}
          label="Sort"
          className="sb-sort"
          value={filters.sort}
          on={false}
          onChange={(v) => set({ sort: v as SceneSort })}
          options={SORTS.map((s) => [s.value, s.label] as const)}
        />
      </div>
    </div>
  )
}

/** A native select drawn as plain text with a caret; a grey fill while it narrows the list. */
function QuietSelect({
  id,
  label,
  value,
  on,
  onChange,
  options,
  className = "",
}: {
  id: string
  label: string
  value: string
  on: boolean
  onChange: (value: string) => void
  options: readonly (readonly [string, string])[]
  className?: string
}) {
  return (
    <span className={`sb-quiet${on ? " is-on" : ""} ${className}`}>
      <label className="sb-visually-hidden" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="sb-quiet-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
  )
}

/** A grid of scene cards, with what to say when there are none. */
export function SceneGrid({ children, empty, onClear }: { children: ReactNode[]; empty: string; onClear?: () => void }) {
  if (children.length === 0) {
    return (
      <div className="sb-empty">
        <p className="sb-empty-title">{empty}</p>
        {onClear && (
          <button type="button" className="sb-link" onClick={onClear}>
            Clear filters
          </button>
        )}
      </div>
    )
  }
  return (
    <ul className="sb-grid" aria-label="Scenes">
      {children}
    </ul>
  )
}
