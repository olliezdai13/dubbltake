import type { ReactNode } from "react"
import { Icon } from "../../../ui"
import { LobbyIcon } from "../lobby-icons"
import { SkeletonTile } from "./BrowserTile"
import type { BrowserScene } from "./browser-model"
import { hasSeeAll, SHELF_CAP, type SeeAllShelfId, type Shelf, type ShelfId } from "./shelves-model"

/**
 * The Scene library's first view: shelves of scenes that swipe sideways,
 * grouped in three bands with their own backgrounds: Players' votes (Butter),
 * Recommended (Good for N players, Short, quick scenes; white) and Custom
 * scenes (yours and other players'; lilac). Then a way into every scene with
 * search and filters. No controls on top: the shelves are the filters. Only the
 * custom shelves have See all; the recommendation shelves don't, as All scenes
 * is where to see everything.
 */
export function Shelves({
  shelves,
  tile,
  upload,
  othersActions,
  loading,
  total,
  onSeeAll,
  onBrowseAll,
}: {
  shelves: readonly Shelf[]
  tile: (scene: BrowserScene) => ReactNode
  /** The dashed upload card, first on Your custom scenes. */
  upload: ReactNode
  /** Get all (or Stop) for Other players' scenes. */
  othersActions: ReactNode
  /** Public scenes are still loading: stand-in cards where they'll go. */
  loading: boolean
  total: number
  onSeeAll: (id: SeeAllShelfId) => void
  onBrowseAll: () => void
}) {
  const byId = new Map(shelves.map((shelf) => [shelf.id, shelf]))
  /** One shelf inside a section: a small title, See all, and the row. */
  const shelfOf = (id: ShelfId, title: string) => {
    const shelf = byId.get(id)
    if (!shelf) return null
    return (
      <section key={id} className={`sb-shelf sb-shelf--${id}`} aria-label={shelf.title}>
        <div className="sb-shelf-head">
          <h4 className="sb-shelf-title">{title}</h4>
          {id === "others" && othersActions}
          {hasSeeAll(id) && (
            <button type="button" className="sb-link" onClick={() => onSeeAll(id)}>
              {id === "yours" ? "See all and manage" : "See all"} <Icon name="next" size={14} />
            </button>
          )}
        </div>
        <ul className="sb-row">
          {id === "yours" && <li className="sb-row-upload">{upload}</li>}
          {shelf.scenes.slice(0, SHELF_CAP).map(tile)}
        </ul>
      </section>
    )
  }
  const votes = byId.get("votes")
  const recommended = byId.has("fit") || byId.has("quick") || loading
  return (
    <div className="sb-shelves">
      {votes && (
        <section className="sb-section is-votes" aria-label={votes.title}>
          <h3 className="sb-section-title">
            <span className="sb-section-badge" aria-hidden="true">
              <LobbyIcon name="people" size={22} />
            </span>
            {votes.title}
          </h3>
          <ul className="sb-row">{votes.scenes.slice(0, SHELF_CAP).map(tile)}</ul>
        </section>
      )}
      {recommended && (
        <section className="sb-section is-recs" aria-label="Recommended">
          <h3 className="sb-section-title">
            <span className="sb-section-badge" aria-hidden="true">
              <LobbyIcon name="film" size={22} />
            </span>
            Recommended
          </h3>
          {loading && (
            <div className="sb-shelf" aria-busy="true" aria-label="Loading scenes">
              <div className="sb-row">
                {Array.from({ length: 4 }, (_, i) => (
                  <SkeletonTile key={i} as="div" />
                ))}
              </div>
            </div>
          )}
          {byId.has("fit") && shelfOf("fit", byId.get("fit")!.title)}
          {byId.has("quick") && shelfOf("quick", byId.get("quick")!.title)}
        </section>
      )}
      <section className="sb-section is-custom" aria-label="Custom scenes">
        <h3 className="sb-section-title">
          <span className="sb-section-badge" aria-hidden="true">
            <Icon name="custom" size={22} />
          </span>
          Custom scenes
        </h3>
        {shelfOf("yours", "Your scenes")}
        {shelfOf("others", "Other players' scenes")}
      </section>
      {total > 0 && (
        <button type="button" className="sb-browse-all" onClick={onBrowseAll}>
          <LobbyIcon name="search" size={18} /> Browse all {total} scenes
        </button>
      )}
    </div>
  )
}
