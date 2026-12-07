import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import type { ClientView, GameClient } from "@dubbltake/shared"
import { GameController, type ControllerView } from "./game-controller"

/** This tab's GameController, for as long as the component is mounted. */
export function useGameController(): [GameController, ControllerView] {
  const [controller] = useState(() => new GameController())
  // Leave any room on unmount, so Vite HMR doesn't leave zombie peers. The controller can be used again after.
  useEffect(() => () => controller.reset(), [controller])
  const subscribe = useCallback((listener: () => void) => controller.subscribe(listener), [controller])
  const view = useSyncExternalStore(subscribe, () => controller.getView())
  return [controller, view]
}

const NO_VIEW: ClientView = { ownId: null, state: null, scenes: new Map(), scene: null, thumbnails: new Map(), manifests: new Map(), roomClosed: false, dubs: [] }

/** A client's view, re-rendering whenever it changes. */
export function useClientView(client: GameClient | null): ClientView {
  const subscribe = useCallback((listener: () => void) => client?.subscribe(listener) ?? (() => {}), [client])
  return useSyncExternalStore(subscribe, () => client?.getView() ?? NO_VIEW)
}
