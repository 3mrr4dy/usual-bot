/**
 * At the end of a chat after the connection went: messages the gateway never answered for, and a
 * reply that ended with nothing to show (`threadRecovery.ts`). Nothing here is sent until you press.
 */
import { CircleAlert } from 'lucide-react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { composerState } from '@/features/composer/composerState'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import '@/components/stateMotion.css'

interface Props {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
}

export function DeliveryRecovery({ gateway, contact, thread }: Props) {
  if (thread.undelivered.length > 0) {
    return (
      <div className="flex flex-col items-end gap-2">
        {thread.undelivered.map((message) => <Undelivered key={message.id} gateway={gateway} contact={contact} thread={thread} message={message} />)}
      </div>
    )
  }
  if (!thread.replyIsMissing) return null
  return (
    <div role="status" className="state-in flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 text-secondary-ink">
      <span className="min-w-0">The last reply didn’t finish, and nothing is running now.</span>
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2.5 text-ink pointer-coarse:h-11" disabled={!thread.canSend} aria-description="Sends “continue”. Steps already done may run again." onClick={() => thread.carryOn()}>
        Ask to Continue
      </Button>
    </div>
  )
}

function Undelivered({ gateway, contact, thread, message }: Props & { message: QueuedMessage }) {
  const refused = message.failure !== undefined
  const attached = thread.isAttached
  const restore = () => {
    const composer = composerState(gateway.id, contact.id)
    // The box shows the edit, not the draft, until it's done.
    if (composer.editing !== null) return announce('You’re editing a message. Send or cancel the edit first.')
    const draft = gateway.drafts.text(contact.id)
    gateway.drafts.setText(contact.id, draft.trim() ? `${message.text}\n\n${draft}` : message.text)
    // Written before the message is let go, so a page closed now has one of the two.
    gateway.drafts.save()
    thread.settleDelivery(message.id)
    composer.requestFocus()
    announce('Back in the message box. Not sent.')
  }
  return (
    <section aria-label={refused ? 'Message not sent' : 'Message not confirmed'} className="state-in w-full max-w-[420px] rounded-[14px] bg-ink/[0.04] px-3.5 py-3 text-[13px] leading-5">
      <p role="status" className="flex gap-1.5 text-ink">
        <CircleAlert className="mt-[3px] size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <span className="min-w-0 wrap-anywhere">{refused ? `Not sent. ${message.failure}` : 'The gateway didn’t confirm this message.'}</span>
      </p>
      {message.text && <p dir="auto" className="mt-1.5 line-clamp-3 wrap-anywhere whitespace-pre-wrap text-secondary-ink">{message.text}</p>}
      <p className="mt-1.5 text-[12px] leading-[18px] text-secondary-ink">
        {!refused && (attached ? 'It may still have arrived. Check the chat before you send it again. ' : 'This chat looks for it once you’re connected. It won’t be sent again by itself. ')}
        {message.hadFiles && 'Its files need attaching again.'}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {message.text.trim() !== '' && <Button type="button" variant="secondary" size="sm" className="h-7 px-2.5 pointer-coarse:h-11" onClick={restore}>Put in Message Box</Button>}
        {!refused && attached && <Button type="button" variant="ghost" size="sm" className="h-7 px-2.5 pointer-coarse:h-11" onClick={() => thread.checkDeliveries()}>Check Again</Button>}
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2.5 text-secondary-ink pointer-coarse:h-11" onClick={() => thread.settleDelivery(message.id)}>Dismiss</Button>
      </div>
    </section>
  )
}
