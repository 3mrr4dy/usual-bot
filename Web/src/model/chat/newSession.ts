/**
 * New session is a page to write on, not a session: one per profile, its words kept as a draft. Only
 * sending the first message makes the session on the gateway, so looking, typing or leaving makes none.
 */
import { GatewayRPCError } from '@/gateway/channel'
import { uuid } from '@/gateway/json'
import { leftOutNotice } from '@/model/chat/slashCommand'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import type { DraftEntry } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** What's written for `profile`'s next session. Never under a session's own ID, so none lists it. */
export function newSessionDraft(gateway: GatewayModel, profile = workspaceOf(gateway).newProfile): DraftEntry {
  return gateway.drafts.entry(profile === 'default' ? 'workspace:new' : 'workspace:new:' + profile)
}

/**
 * Each profile's start that hasn't succeeded yet. A session can be made and its answer lost: trying
 * again with the same key gets that one, not another.
 */
const starts = new WeakMap<GatewayModel, Map<string, string>>()

/** From the press until the draft is dealt with: `creating` ends a step before that. */
const sending = new WeakSet<GatewayModel>()

/**
 * Sends the draft as a new session's first message, wherever you've gone by the time it's made.
 * `null`: there was nothing to send, or one is already starting. The draft goes only once the session
 * has its words.
 */
export async function sendFirstMessage(gateway: GatewayModel): Promise<{ id: string } | { problem: string } | null> {
  if (sending.has(gateway)) return null
  sending.add(gateway)
  try {
    return await sendDraft(gateway)
  } finally {
    sending.delete(gateway)
  }
}

async function sendDraft(gateway: GatewayModel): Promise<{ id: string } | { problem: string } | null> {
  const workspace = workspaceOf(gateway)
  const profile = workspace.newProfile
  const draft = newSessionDraft(gateway, profile)
  const first = draft.text
  if (!first.trim() || workspace.creating) return null
  // A command that sends nothing would leave its session empty.
  const notice = leftOutNotice(first.trim())
  if (notice) return { problem: workspace.refuseStart(notice) }

  const keys = starts.get(gateway) ?? new Map<string, string>()
  starts.set(gateway, keys)
  const earlier = keys.get(profile)
  const key = earlier ?? 'usual-bot-start-' + uuid().toLowerCase()
  keys.set(profile, key)
  const id = await workspace.create(profile, { key, again: earlier !== undefined })
  if (id === null) {
    // The session that key made is gone, so asking for it again would never work.
    if (workspace.createFailure instanceof GatewayRPCError && workspace.createFailure.reason === 'not_found') keys.delete(profile)
    return { problem: workspace.createError ?? 'Couldn’t start the session. Try again.' }
  }
  keys.delete(profile)
  const contact = sessionContact(id)
  const thread = gateway.thread(contact)
  if (thread.canSend) thread.send(first)
  else gateway.drafts.setText(contact, first)
  if (draft.text === first) draft.setText('')
  gateway.drafts.save()
  return { id }
}
