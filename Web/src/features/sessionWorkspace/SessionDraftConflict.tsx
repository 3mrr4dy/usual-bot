/** Two browsers wrote different drafts for this session: says so over the conversation, and shows both to choose from. */
import { GitCompareArrows } from 'lucide-react'
import { useState } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { relativeTime } from '@/features/profile/ProfileParts'
import { textDirection } from '@/lib/bidi'
import { type DraftChoice, draftSyncOf } from '@/model/chat/draftSync'
import { sessionContact } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function SessionDraftConflict({ gateway, id }: { gateway: GatewayModel; id: string }) {
  const sync = useModel(draftSyncOf(gateway))
  const mine = useModel(gateway.drafts.entry(sessionContact(id))).text
  const [open, setOpen] = useState(false)
  const conflict = sync.conflicts.get(id)
  if (!conflict) return null
  const hasMine = mine.trim() !== ''
  const choose = (choice: DraftChoice) => {
    // Refused when the other text moved on: the dialog then shows the newer one.
    if (sync.resolve(id, choice, conflict)) setOpen(false)
  }
  return (
    <>
      <div role="status" className="flex shrink-0 items-center gap-2.5 border-b border-border bg-surface px-4 py-2 text-[13px] leading-5 text-ink">
        <GitCompareArrows className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <p className="min-w-0 flex-1">Another browser has a different draft for this session.</p>
        <Button type="button" variant="outline" size="sm" className="shrink-0 pointer-coarse:h-11" onClick={() => setOpen(true)}>
          Compare
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(640px,calc(100%-32px))] flex-col gap-4 overflow-hidden bg-floating shadow-float sm:max-w-[560px]">
          <DialogHeader className="text-start">
            <DialogTitle className="text-[15px] font-semibold">Choose a draft</DialogTitle>
            <DialogDescription className="text-[13px] leading-5 text-secondary-ink">Both are kept until you choose. Nothing is sent.</DialogDescription>
          </DialogHeader>
          <div className="thin-scroll flex min-h-0 flex-col gap-3 overflow-y-auto">
            <Version title="This browser" text={mine} />
            <Version title="Another browser" note={relativeTime(conflict.updatedAt, Date.now(), false)} text={conflict.text} />
          </div>
          <div className="flex flex-wrap justify-end gap-2 [&>button]:pointer-coarse:h-11">
            <Button type="button" variant="outline" size="sm" onClick={() => choose('mine')}>
              {hasMine ? 'Use This Browser’s' : 'Discard the Other'}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => choose('theirs')}>
              Use the Other
            </Button>
            {hasMine && (
              <Button type="button" size="sm" onClick={() => choose('both')}>
                Keep Both
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Version({ title, note, text }: { title: string; note?: string; text: string }) {
  const empty = text.trim() === ''
  return (
    <section aria-label={title} className="shrink-0 rounded-[12px] border border-border bg-surface p-3">
      <div className="flex min-h-8 items-center gap-2">
        <h3 className="min-w-0 flex-1 text-[12.5px] font-medium text-secondary-ink">
          {title}
          {note && ` · ${note}`}
        </h3>
        {!empty && <CopyButton text={text} accessibleLabel={`Copy the draft from ${title === 'This browser' ? 'this browser' : 'another browser'}`} icon />}
      </div>
      <p dir={empty ? undefined : textDirection(text)} tabIndex={empty ? undefined : 0} className="thin-scroll max-h-44 overflow-y-auto text-start text-[14px] leading-6 whitespace-pre-wrap text-ink outline-none select-text [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring">
        {empty ? <span className="text-secondary-ink">Empty: it was sent or cleared here.</span> : text}
      </p>
    </section>
  )
}
