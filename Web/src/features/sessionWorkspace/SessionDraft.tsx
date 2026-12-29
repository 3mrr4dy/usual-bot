/** What was written for a session that can't be opened: read it, select it or copy it. Nothing here sends. */
import { CopyButton } from '@/components/CopyButton'
import { textDirection } from '@/lib/bidi'
import { sessionContact } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function SessionDraft({ gateway, id }: { gateway: GatewayModel; id: string }) {
  const contact = sessionContact(id)
  // Read by address, so it's here after a reload too, when the session itself is no longer listed.
  const draft = useModel(gateway.drafts.entry(contact))
  const quotes = draft.quotes.map((quote) => [quote.excerpt.replace(/^/gm, '> '), quote.note].filter((part) => part.trim()).join('\n'))
  const kept = gateway.drafts.outbox(contact)
  const held = kept.map((message) => message.text)
  // Sent just before the connection went: the gateway may have it.
  const unsure = kept.some((message) => (message.outbox === 'confirming' || message.outbox === 'unconfirmed') && message.failure === undefined)
  const text = [...held, ...quotes, draft.text].filter((part) => part.trim()).join('\n\n')
  if (!text) return null
  return (
    <section aria-label="Unsent draft" className="mt-6 w-full max-w-[480px] rounded-[16px] bg-surface p-3 text-start ring-1 ring-ink/10 ring-inset">
      <div className="flex items-center justify-between gap-3 ps-1">
        <h2 className="text-[13px] font-medium">Unsent draft</h2>
        <CopyButton text={text} accessibleLabel="Copy draft" icon />
      </div>
      <textarea readOnly rows={2} aria-label="Unsent draft" dir={textDirection(text)} value={text}
        className="thin-scroll mt-2 block max-h-60 w-full resize-none rounded-[10px] bg-transparent px-1 py-1 text-start text-[15px] leading-6 text-ink outline-none [field-sizing:content] focus-visible:ring-2 focus-visible:ring-ring" />
      <p className="px-1 pt-1.5 text-[12px] leading-4 text-secondary-ink">{unsure ? 'Kept in this browser. Part of it may have been sent: the gateway never confirmed it.' : 'Kept in this browser. It hasn’t been sent.'}</p>
    </section>
  )
}
