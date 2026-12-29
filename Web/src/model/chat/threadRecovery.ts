/**
 * Web only: what became of a message sent just before the connection went, and of a reply that ended
 * without an answer. A mixin of `ChatThread`.
 *
 * A message sent as a turn is kept with the drafts until the gateway answers for it. When the answer
 * never comes, the gateway may or may not have it, so it's never sent again from here: the chat is
 * loaded in full, and the message goes from this list once the gateway's own copy shows it. One that
 * still isn't there waits for you, to put back in the box or dismiss.
 */
import { describeError, isTimeout } from '@/gateway/errors'
import { at, field, rows, str } from '@/gateway/json'
import type { Opened } from '@/model/chat/botChat'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type QueuedMessage, queuedMessage } from '@/model/chat/queuedMessage'
import { linkWent } from '@/model/chat/threadOutbox'
import type { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

const sameWords = (text: string, other: string | undefined) => other !== undefined && other.trim() === text.trim()

export class ThreadRecovery {
  /** Sent, with no word from the gateway, or turned down: they show at the end of the chat until you or its history settles them. */
  get undelivered(): QueuedMessage[] {
    return (this as unknown as ChatThread).deliveries.filter((item) => item.outbox === 'unconfirmed')
  }

  /** The newest message has no whole reply, and nothing is working on one. */
  get replyIsMissing(): boolean {
    const thread = this as unknown as ChatThread
    const after = thread.missingReplyAfter
    if (after === null || !thread.isAttached || thread.state.isRunning || thread.queue.length > 0 || thread.deliveries.length > 0 || thread.state.failure) return false
    const newest = thread.state.items.findLast((item) => item.content.kind !== 'notice' && item.content.kind !== 'background')
    return newest?.id === after
  }

  /** Kept before it goes, so a page closed mid-send still has it. `typed` is what you wrote; its files go up apart. */
  trackDelivery(this: ChatThread, id: string, typed: string, hasFiles: boolean) {
    // The bubble is already in the chat, so it counts itself.
    const copies = this.historyOmitted ? null : this.state.items.filter((item) => item.content.kind === 'user' && sameWords(typed, item.content.text)).length
    this.deliveries = [...this.deliveries, queuedMessage(id, typed, { outbox: 'confirming', copies: hasFiles ? null : copies, hadFiles: hasFiles || undefined })]
    this.update()
  }

  /** The gateway has it, or you took care of it. */
  settleDelivery(this: ChatThread, id: string) {
    if (!this.deliveries.some((item) => item.id === id)) return
    this.deliveries = this.deliveries.filter((item) => item.id !== id)
    this.update()
  }

  /** A send that failed: `failure` says why only when the gateway turned it down. No answer isn't a no. */
  deliveryFailed(this: ChatThread, id: string, error: unknown) {
    const unknown = linkWent(error) || isTimeout(error)
    this.deliveries = this.deliveries.map((item) => (item.id === id ? { ...item, outbox: 'unconfirmed', failure: unknown ? undefined : describeError(error) } : item))
  }

  /** Looks for them in the chat as the gateway has it. Only finding one says anything: a missing one may still be on its way. */
  reconcileDeliveries(this: ChatThread, opened: Opened) {
    if (this.deliveries.length === 0) return
    const known = new Set([
      ...opened.history.flatMap((message) => message.submissionId ?? []),
      ...rows(field(opened.queue, 'pending')).flatMap((row) => str(field(row, 'input_id')) ?? [])
    ])
    const said = this.state.items.flatMap((item) => (item.content.kind === 'user' ? [item.content.text] : []))
    this.deliveries = this.deliveries.filter((item) => {
      if (known.has(item.id)) return false
      // A gateway that keeps no IDs: as many of the same words as there were with this one.
      return opened.historyOmitted || item.copies == null || said.filter((text) => sameWords(item.text, text)).length < item.copies
    })
  }

  /** An event that names the message proves it arrived. */
  confirmFromEvent(this: ChatThread, payload: unknown) {
    if (this.deliveries.length === 0) return
    for (const id of [str(field(payload, 'submission_id')), str(field(payload, 'user_submission_id')), str(at(payload, 'persisted_turn', 'submission_id'))]) {
      if (id !== undefined) this.deliveries = this.deliveries.filter((item) => item.id !== id)
    }
  }

  /** Loads the chat again to look for them. Sends nothing. */
  checkDeliveries(this: ChatThread) {
    if (!this.isAttached || !this.context.link()) return
    this.forcesFullOpen = true
    const stored = this.storedSessionId
    this.detach()
    this.open(stored ?? undefined)
  }

  /** Whether the chat as just loaded stops at a message of yours, or at work with no answer after it. */
  noteMissingReply(this: ChatThread, opened: Opened) {
    this.missingReplyAfter = opened.running || opened.historyOmitted ? null : unanswered(this.state, opened.history)
  }
}

/** The last item of a turn you started that has no reply; `null` when it was answered, stopped or wasn't yours. */
function unanswered(state: ThreadState, history: readonly HistoryMessage[]): number | null {
  // A Bot that chose to say nothing answered: its row is there, though the chat doesn't show it.
  const last = history.findLast((message) => message.role === 'user' || message.role === 'tool' || message.role === 'assistant')
  if (!last || (last.role === 'assistant' && (last.text ?? '').trim() !== '')) return null
  const items = state.items.filter((item) => item.content.kind !== 'background')
  const newest = items.at(-1)
  if (!newest || (newest.content.kind !== 'user' && newest.content.kind !== 'activity')) return null
  const starter = items.findLast((item) => !['activity', 'assistant', 'progress', 'approvals'].includes(item.content.kind))
  return starter?.content.kind === 'user' ? newest.id : null
}
