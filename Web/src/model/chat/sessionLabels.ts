/**
 * What this browser calls a Bot's sessions: a name of your own, a pin and an archived mark. In
 * localStorage, one entry per gateway, deleted with the gateway's other keeps when it signs out.
 * Nothing of the chat itself is kept. The demo keeps them only while the page is open.
 */
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { attachToGateways } from '@/model/gateway/attachments'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

export type SessionLabel = { name?: string; pinned?: boolean; archived?: boolean }

type LabelsBySession = Map<string, SessionLabel>

const unlabelled: SessionLabel = Object.freeze({})

export function sessionLabelsKey(gatewayId: string) {
  return `sessionLabels.${gatewayId}`
}

function entriesOf(value: unknown): Array<[string, unknown]> {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []
}

/** Only what a label holds, with a name on one line; `null` when nothing is left. */
function cleaned(value: unknown): SessionLabel | null {
  const from = Object.fromEntries(entriesOf(value))
  const label: SessionLabel = {}
  const name = typeof from.name === 'string' ? from.name.replace(/\s+/g, ' ').trim() : ''
  if (name) label.name = name
  if (from.pinned === true) label.pinned = true
  if (from.archived === true) label.archived = true
  return Object.keys(label).length ? Object.freeze(label) : null
}

function read(gatewayId: string): Map<string, LabelsBySession> {
  const byContact = new Map<string, LabelsBySession>()
  for (const [contactId, stored] of entriesOf(local.getJSON<unknown>(sessionLabelsKey(gatewayId), null))) {
    const sessions: LabelsBySession = new Map()
    for (const [sessionId, value] of entriesOf(stored)) {
      const label = cleaned(value)
      if (label) sessions.set(sessionId, label)
    }
    if (sessions.size) byContact.set(contactId, sessions)
  }
  return byContact
}

export class SessionLabels extends Observable {
  private byContact: Map<string, LabelsBySession>

  /** `gatewayId` `null` keeps them only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    super()
    this.byContact = gatewayId === null ? new Map() : read(gatewayId)
  }

  /** The same object until the label changes. Empty when the session has none. */
  get(contactId: string, sessionId: string): SessionLabel {
    return this.byContact.get(contactId)?.get(sessionId) ?? unlabelled
  }

  /** Changes what `patch` names and keeps the rest; `undefined`, `false` or a blank name clears. */
  set(contactId: string, sessionId: string, patch: Partial<SessionLabel>) {
    const now = this.get(contactId, sessionId)
    const next = cleaned({ ...now, ...patch })
    if (now.name === next?.name && now.pinned === next?.pinned && now.archived === next?.archived) return
    const sessions: LabelsBySession = this.byContact.get(contactId) ?? new Map()
    if (next) sessions.set(sessionId, next)
    else sessions.delete(sessionId)
    if (sessions.size) this.byContact.set(contactId, sessions)
    else this.byContact.delete(contactId)
    this.update()
  }

  reset(contactId: string, sessionId: string) {
    this.set(contactId, sessionId, { name: undefined, pinned: undefined, archived: undefined })
  }

  /** A Bot renamed on the gateway keeps its labels; one already under the new ID wins. */
  move(from: string, to: string) {
    const moved = this.byContact.get(from)
    if (!moved || from === to) return
    this.byContact.set(to, new Map([...moved, ...(this.byContact.get(to) ?? [])]))
    this.byContact.delete(from)
    this.update()
  }

  /** A Bot that's gone. */
  forget(contactId: string) {
    if (this.byContact.delete(contactId)) this.update()
  }

  /** The gateway signed out: a page still open mustn't write the old labels back. */
  clear() {
    this.byContact.clear()
    this.update()
  }

  private update() {
    if (this.gatewayId !== null) {
      const kept = Object.fromEntries([...this.byContact].map(([id, sessions]) => [id, Object.fromEntries(sessions)]))
      local.setJSON(sessionLabelsKey(this.gatewayId), this.byContact.size ? kept : undefined)
    }
    this.changed()
  }
}

const labels = new WeakMap<GatewayModel, SessionLabels>()
/** The labels in use for each signed-in gateway, to empty when it's wiped. */
const inUse = new Map<string, SessionLabels>()

GatewayStore.onWipe((gatewayId) => {
  local.set(sessionLabelsKey(gatewayId), null)
  inUse.get(gatewayId)?.clear()
  inUse.delete(gatewayId)
})

/** This browser's labels for the sessions of a gateway's Bots; read them with `useModel`. */
export function sessionLabels(gateway: GatewayModel): SessionLabels {
  let found = labels.get(gateway)
  if (!found) {
    const made = new SessionLabels(gateway.isDemo ? null : gateway.id)
    gateway.events.on('agentMoved', ({ from, to }) => made.move(from, to))
    gateway.events.on('agentForgotten', (id) => made.forget(id))
    labels.set(gateway, made)
    if (!gateway.isDemo) inUse.set(gateway.id, made)
    found = made
  }
  return found
}

// From the start, so a Bot renamed or deleted before any sessions screen opens is followed too.
attachToGateways((gateway) => {
  sessionLabels(gateway)
})
