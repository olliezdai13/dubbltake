/**
 * The #mocks page: every game screen with made-up data, to check layouts
 * without playing a game. The index lists the mocks; picking one shows it
 * in iframes at several frame widths side by side, since the frame lays
 * itself out by its own width (ui/frame-layout.ts). Each iframe loads the
 * mock alone (`#mocks/<id>?bare`, MockScreen.tsx).
 */

import { useMemo, useState } from "react"
import { FRAME_MIN_WIDTH, FULL_LAYOUT_MIN_WIDTH, LEFT_DOCKED_MIN_WIDTH } from "../ui/frame-layout"
import { Button, Wordmark } from "../ui"
import { MOCK_FIXTURES, MOCK_GROUPS, mockFixture, type MockFixture } from "./fixtures"
import { MockScreen } from "./MockScreen"
import { mockHash, parseMockRoute, type MockRoute } from "./route"
import "./mocks.css"

const HEIGHT = 800

/** Frame widths to compare, around where the side panels collapse, plus phones (with their own heights). */
const WIDTHS: { width: number; height?: number; note?: string }[] = [
  { width: 360, height: 740, note: "small phone" },
  { width: 390, height: 844, note: "phone" },
  { width: 844, height: 390, note: "phone sideways" },
  { width: FRAME_MIN_WIDTH, note: "frame minimum" },
  { width: LEFT_DOCKED_MIN_WIDTH - 1, note: "players collapse" },
  { width: 1100 },
  { width: FULL_LAYOUT_MIN_WIDTH - 1, note: "chat collapses" },
  { width: 1280 },
  { width: 1440 },
  { width: 1920 },
]
const heightOf = (width: number) => WIDTHS.find((w) => w.width === width)?.height ?? HEIGHT
const DEFAULT_WIDTHS = [390, LEFT_DOCKED_MIN_WIDTH - 1, FULL_LAYOUT_MIN_WIDTH - 1, 1280, 1440, 1920]
const ZOOMS = [0.25, 0.33, 0.5, 0.75, 1]
const WIDTHS_KEY = "dt-mocks-widths"
const ZOOM_KEY = "dt-mocks-zoom"

export function Mocks({ hash, onBack }: { hash: string; onBack: () => void }) {
  const route = useMemo(() => parseMockRoute(hash), [hash])
  if (route.bare) return <MockScreen route={route} />
  const fixture = route.id ? mockFixture(route.id) : undefined
  return (
    <div className="mk" data-theme="dark">
      <header className="mk-top">
        <Wordmark size="sm" />
        <a className="mk-top-title" href={mockHash({ id: null })}>
          Mocks
        </a>
        <a className="mk-top-link" href="#styleguide">
          Styleguide
        </a>
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back to the game
        </Button>
      </header>
      {fixture ? <Viewer key={fixture.id} fixture={fixture} route={route} /> : <Index missing={route.id} />}
    </div>
  )
}

function Index({ missing }: { missing: string | null }) {
  return (
    <main className="mk-index">
      {missing && <p className="mk-warn">No mock called "{missing}".</p>}
      <p className="mk-lead">
        Every screen of a room, from made-up game states run through the real reducer. Pick one to see it at several widths. Time is frozen at a set
        moment, and intents only go to the console. Video is a placeholder drawn in the browser.
      </p>
      {MOCK_GROUPS.map((group) => {
        const mocks = MOCK_FIXTURES.filter((f) => f.group === group)
        return (
          <section key={group} className="mk-group">
            <h2 className="mk-group-title">{group}</h2>
            <ul className="mk-list">
              {mocks.map((f) => (
                <li key={f.id}>
                  <a className="mk-item" href={mockHash({ id: f.id })}>
                    <span className="mk-item-title">{f.title}</span>
                    {f.notes && <span className="mk-item-notes">{f.notes}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </main>
  )
}

function Viewer({ fixture, route }: { fixture: MockFixture; route: MockRoute }) {
  const setup = useMemo(() => fixture.build(), [fixture])
  const [widths, setWidths] = useStored<number[]>(WIDTHS_KEY, DEFAULT_WIDTHS)
  const [zoom, setZoom] = useStored<number>(ZOOM_KEY, 0.5)
  const index = MOCK_FIXTURES.indexOf(fixture)
  const prev = MOCK_FIXTURES[index - 1]
  const next = MOCK_FIXTURES[index + 1]
  const { state } = setup
  const timed = state.phase !== "lobby"
  const defaultT = Math.round((setup.at - state.phaseTiming.startsAt) / 100) / 10
  const go = (change: Partial<MockRoute>) => (window.location.hash = mockHash({ ...route, ...change, id: fixture.id }))
  const frameRoute = { ...route, id: fixture.id, bare: true }
  const src = (width: number) => `${window.location.pathname}${window.location.search}${mockHash(frameRoute)}&w=${width}`

  return (
    <main className="mk-viewer">
      <div className="mk-bar">
        <div className="mk-bar-row">
          <a className="mk-nav" href={prev ? mockHash({ id: prev.id }) : undefined} aria-disabled={!prev}>
            Previous
          </a>
          <select className="mk-select" value={fixture.id} onChange={(e) => (window.location.hash = mockHash({ id: e.target.value }))} aria-label="Mock">
            {MOCK_GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {MOCK_FIXTURES.filter((f) => f.group === group).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <a className="mk-nav" href={next ? mockHash({ id: next.id }) : undefined} aria-disabled={!next}>
            Next
          </a>
          <a className="mk-nav" href={mockHash(frameRoute)} target="_blank" rel="noreferrer">
            Open alone
          </a>
        </div>
        {fixture.notes && <p className="mk-notes">{fixture.notes}</p>}

        <div className="mk-bar-row">
          <label className="mk-field">
            View as
            <select className="mk-select" value={route.as ?? setup.ownId} onChange={(e) => go({ as: e.target.value === setup.ownId ? null : e.target.value })}>
              {state.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isHost ? " (host)" : ""}
                  {p.id === setup.ownId ? " (default)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="mk-field" title={timed ? "Seconds from the phase's content start; negative is the lead-in" : "The lobby has no clock"}>
            Moment (s)
            <input
              className="mk-input"
              type="number"
              step={0.5}
              disabled={!timed}
              placeholder={timed ? String(defaultT) : "n/a"}
              defaultValue={route.t ?? ""}
              onKeyDown={(e) => e.key === "Enter" && go({ t: parseMoment(e.currentTarget.value) })}
              onBlur={(e) => parseMoment(e.currentTarget.value) !== route.t && go({ t: parseMoment(e.currentTarget.value) })}
            />
          </label>
          <label className="mk-check">
            <input type="checkbox" checked={!route.live} onChange={(e) => go({ live: !e.target.checked })} />
            Freeze time
          </label>
          <label className="mk-check">
            <input type="checkbox" checked={route.sound} onChange={(e) => go({ sound: e.target.checked })} />
            Sound
          </label>
        </div>

        <div className="mk-bar-row">
          <span className="mk-field-label">Widths</span>
          {WIDTHS.map(({ width, note }) => (
            <label key={width} className="mk-check" title={note}>
              <input
                type="checkbox"
                checked={widths.includes(width)}
                onChange={(e) => setWidths(e.target.checked ? [...widths, width].sort((a, b) => a - b) : widths.filter((w) => w !== width))}
              />
              {width}
              {note && <span className="mk-check-note">{note}</span>}
            </label>
          ))}
          <label className="mk-field">
            Zoom
            <select className="mk-select" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
              {ZOOMS.map((z) => (
                <option key={z} value={z}>
                  {Math.round(z * 100)}%
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="mk-frames">
        {widths.map((width) => (
          <figure key={width} className="mk-frame">
            <figcaption className="mk-frame-caption">
              {width} x {heightOf(width)}
            </figcaption>
            <div className="mk-frame-box" style={{ width: width * zoom, height: heightOf(width) * zoom }}>
              <iframe
                key={src(width)}
                className="mk-iframe"
                title={`${fixture.title} at ${width}px`}
                src={src(width)}
                width={width}
                height={heightOf(width)}
                style={{ transform: `scale(${zoom})` }}
              />
            </div>
          </figure>
        ))}
      </div>
    </main>
  )
}

function parseMoment(value: string): number | null {
  const n = Number(value)
  return value.trim() === "" || !Number.isFinite(n) ? null : n
}

/** A per-viewer setting kept in localStorage, if it's there. */
function useStored<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? fallback : (JSON.parse(raw) as T)
    } catch {
      return fallback
    }
  })
  const set = (next: T) => {
    setValue(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Only a convenience.
    }
  }
  return [value, set]
}
