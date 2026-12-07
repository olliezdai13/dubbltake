/**
 * The scene's roles as a row of coloured tags, each with its name typed in
 * place. The colour is the one its lines wear on the timeline. A role with
 * lines can't be deleted until they're moved or deleted.
 */

import { useEffect, useRef, type CSSProperties } from "react"
import { TEXT_LIMITS, typingText, type SceneRole } from "@dubbltake/shared"
import { Button, Icon } from "../ui"

interface RoleBarProps {
  roles: readonly SceneRole[]
  colorFor: (roleId: string) => string
  /** Lines per role id. */
  counts: ReadonlyMap<string, number>
  /** Set right after a role is added, so its name field takes the cursor. Cleared with onFocused. */
  focusId: string | null
  onFocused: () => void
  onAdd: () => void
  onRename: (id: string, name: string) => void
  /** The name field lost the cursor: tidy the name (no spaces at the ends). */
  onRenameDone: (id: string) => void
  onDelete: (id: string) => void
}

export function RoleBar({ roles, colorFor, counts, focusId, onFocused, onAdd, onRename, onRenameDone, onDelete }: RoleBarProps) {
  const inputs = useRef(new Map<string, HTMLInputElement>())
  // Only a role just added takes the cursor, once: opening or starting a scene focuses nothing.
  useEffect(() => {
    if (!focusId) return
    inputs.current.get(focusId)?.select()
    onFocused()
  }, [focusId, onFocused])

  return (
    <div className="ed-roles" role="group" aria-label="Roles">
      <span className="ed-label">Roles</span>
      {roles.map((role) => {
        const count = counts.get(role.id) ?? 0
        return (
          <span key={role.id} className="ed-role" style={{ "--role": colorFor(role.id) } as CSSProperties}>
            <input
              ref={(el) => {
                if (el) inputs.current.set(role.id, el)
                else inputs.current.delete(role.id)
              }}
              className="ed-role-name"
              type="text"
              value={role.name}
              placeholder="Name"
              aria-label="Role name"
              aria-invalid={!role.name.trim()}
              size={Math.max(4, role.name.length + 1)}
              maxLength={TEXT_LIMITS.roleName}
              onChange={(e) => onRename(role.id, typingText(e.target.value, TEXT_LIMITS.roleName))}
              onBlur={() => onRenameDone(role.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur()
              }}
            />
            <span className="ed-role-count" title={`${count} ${count === 1 ? "line" : "lines"}`}>
              {count}
            </span>
            <button
              type="button"
              className="ed-role-delete"
              disabled={count > 0}
              aria-label={`Delete ${role.name || "role"}`}
              title={count > 0 ? "Move or delete this role's lines first" : "Delete role"}
              onClick={() => onDelete(role.id)}
            >
              <Icon name="close" size={14} />
            </button>
          </span>
        )
      })}
      <Button variant="ghost" size="sm" icon="plus" onClick={onAdd}>
        {roles.length === 0 ? "Add a role" : "Role"}
      </Button>
    </div>
  )
}
