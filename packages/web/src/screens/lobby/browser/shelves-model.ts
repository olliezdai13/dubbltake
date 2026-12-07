/**
 * The Scene library's shelves: themed rows of scenes that swipe sideways, in
 * place of tabs and filters. Two are recommendations from recommend.ts, mixing
 * public scenes, your own and other players'; two are collections; and one
 * shows players' votes. Pure.
 */

import { goodForPlayers, mostVoted, quickScenes, type RecContext } from "@dubbltake/shared"
import { sortByNewest, type BrowserScene } from "./browser-model"

export type ShelfId = "votes" | "fit" | "quick" | "yours" | "others"

export interface Shelf {
  id: ShelfId
  title: string
  /** Every scene on the shelf, in order. The row shows the first SHELF_CAP. */
  scenes: BrowserScene[]
}

/** Cards a shelf's row shows before See all (or All scenes, for the recommendation shelves). */
export const SHELF_CAP = 10

/** The shelves with See all: the custom ones. The recommendation shelves have none, so "all" only means All scenes there. */
export type SeeAllShelfId = Extract<ShelfId, "yours" | "others">

export function hasSeeAll(id: ShelfId): id is SeeAllShelfId {
  return id === "yours" || id === "others"
}

export function shelfTitle(id: ShelfId, players: number): string {
  switch (id) {
    case "votes":
      return "Players' votes"
    case "fit":
      return players === 1 ? "Good for 1 player" : `Good for ${players} players`
    case "quick":
      return "Short, quick scenes"
    case "yours":
      return "Your custom scenes"
    case "others":
      return "Other players' scenes"
  }
}

export interface ShelfInput {
  /** Every scene there is, each once (public, yours and other players'). */
  all: readonly BrowserScene[]
  /** Votes by scene hash. Empty outside a room. */
  votes: Readonly<Record<string, readonly string[]>>
  ctx: RecContext
  /** Whether this is a room with others in it: outside one (the landing page) there's nothing to fit. */
  inRoom: boolean
}

/**
 * The shelves, top to bottom: Players' votes (once someone has voted),
 * Good for N players (in a room), Short, quick scenes, Your
 * custom scenes (always, as it's where uploading is) and Other players'
 * scenes. Empty recommendation shelves are left out.
 */
export function buildShelves({ all, votes, ctx, inRoom }: ShelfInput): Shelf[] {
  const shelf = (id: ShelfId, scenes: BrowserScene[]): Shelf => ({ id, title: shelfTitle(id, ctx.players), scenes })
  const shelves: Shelf[] = [
    shelf("votes", mostVoted(all, votes, ctx)),
    shelf("fit", inRoom ? goodForPlayers(all, ctx) : []),
    shelf("quick", quickScenes(all, ctx)),
    shelf("yours", sortByNewest(all.filter((s) => s.source === "mine"))),
    shelf("others", all.filter((s) => s.source === "room")),
  ]
  return shelves.filter((s) => s.id === "yours" || s.scenes.length > 0)
}
