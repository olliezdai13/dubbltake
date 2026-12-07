import { LICENCES, type LicenceId } from "@dubbltake/shared"
import { JURISDICTIONS, type RightsDraft } from "./rights"

export interface RightsPanelProps {
  value: RightsDraft
  onChange: (value: RightsDraft) => void
  disabled?: boolean
}

/**
 * The licences in the dropdown, a group per kind in the table's order:
 * public domain, CC BY, CC BY-SA, then the non-commercial ones.
 */
const LICENCE_GROUPS: { label: string; ids: LicenceId[] }[] = (() => {
  const groups = new Map<string, LicenceId[]>()
  for (const id of Object.keys(LICENCES) as LicenceId[]) {
    const { name, attribution, nonCommercial } = LICENCES[id]
    const kind = attribution ? name.replace(/ [\d.]+$/, "") : "Public domain"
    const label = nonCommercial ? `${kind} (non-commercial)` : kind
    groups.set(label, [...(groups.get(label) ?? []), id])
  }
  return [...groups].map(([label, ids]) => ({ label, ids }))
})()

/**
 * The scene's licence and where it's stated, for starter scenes. At the bottom
 * of the editor and folded away until opened: a scene for your own games needs
 * none. The film it's from is the Source title by the scene's name, not in
 * here. With Licence set to None only the picker shows, and the scene saves
 * with no rights record; what was typed stays in memory in case the licence is
 * picked again.
 */
export function RightsPanel({ value, onChange, disabled = false }: RightsPanelProps) {
  const set = (patch: Partial<RightsDraft>) => onChange({ ...value, ...patch })
  const licence = value.licence ? LICENCES[value.licence] : null
  return (
    <details className="ed-rights">
      <summary>
        Rights: <strong>{licence ? licence.name : "None"}</strong>
        <span className="ed-muted"> (only starter scenes need them)</span>
      </summary>
      <fieldset className="ed-rights-grid" disabled={disabled}>
        <label htmlFor="ed-rights-licence">Licence</label>
        <select id="ed-rights-licence" className="dt-input" value={value.licence} onChange={(e) => set({ licence: e.target.value as LicenceId | "" })}>
          <option value="">None</option>
          {LICENCE_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.ids.map((id) => (
                <option key={id} value={id}>
                  {LICENCES[id].name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        {licence && (
          <>
            <label htmlFor="ed-rights-url">Source link</label>
            <input id="ed-rights-url" className="dt-input" type="url" value={value.sourceUrl} onChange={(e) => set({ sourceUrl: e.target.value })} placeholder="https://... where the licence is stated" />

            <label htmlFor="ed-rights-credit">Credit</label>
            <input
              id="ed-rights-credit"
              className="dt-input"
              type="text"
              value={value.attribution}
              onChange={(e) => set({ attribution: e.target.value })}
              placeholder={licence.attribution ? "As the licence asks, plus what was changed" : "Optional"}
            />

            <span>Checked</span>
            <span className="ed-rights-checked">
              {JURISDICTIONS.map((j) => (
                <label key={j}>
                  <input
                    type="checkbox"
                    checked={value.jurisdictionsChecked.includes(j)}
                    onChange={(e) =>
                      set({ jurisdictionsChecked: e.target.checked ? [...value.jurisdictionsChecked, j] : value.jurisdictionsChecked.filter((x) => x !== j) })
                    }
                  />{" "}
                  {j}
                </label>
              ))}
              <input id="ed-rights-date" className="dt-input" type="date" aria-label="Date checked" value={value.dateVerified} onChange={(e) => set({ dateVerified: e.target.value })} />
            </span>
          </>
        )}
      </fieldset>
    </details>
  )
}
