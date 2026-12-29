/** Only the user's explicit organization of a standalone session can cross browsers. */
export type WorkspaceLabel = { id: string; title?: string; pinned?: boolean; archived?: boolean }

export interface LabelRequest {
  userId: string
  provider: string
  /** A first import fills gaps without overwriting another browser's existing choices. */
  initial: boolean
  changes: WorkspaceLabel[]
}

export const maxLabelBatch = 64
export const maxLabelLength = 512

/** Never allow an unknown field, preview or draft onto the wire or into the state file. */
export function labelOf(value: unknown): WorkspaceLabel | null {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null
  const { id, title, pinned, archived } = value as Record<string, unknown>
  if (typeof id !== 'string' || !/^(?:@[a-zA-Z0-9_-]{1,64}:)?[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(id)) return null
  const result: WorkspaceLabel = { id }
  if (title !== undefined) {
    if (typeof title !== 'string' || title.length > maxLabelLength) return null
    result.title = title.trim().replace(/\s+/g, ' ')
  }
  if (pinned !== undefined) {
    if (typeof pinned !== 'boolean') return null
    result.pinned = pinned
  }
  if (archived !== undefined) {
    if (typeof archived !== 'boolean') return null
    result.archived = archived
  }
  return Object.keys(result).length > 1 ? result : null
}
