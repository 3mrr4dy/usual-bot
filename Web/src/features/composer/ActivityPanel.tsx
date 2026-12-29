/** The parts a panel opened from the row above the message box is made of (`ActivityRow`): its heading, its words and its buttons, padding included. */
import { LoaderCircle, type LucideIcon, X } from 'lucide-react'
import { createContext, type ReactNode, useContext } from 'react'
import { Button } from '@/components/ui/button'
import type { ChipAction, ChipTone } from '@/features/composer/activityChips'
import { cn } from '@/lib/utils'

/** Closes the panel this is in. `focus: false` when something else takes the keyboard, such as the message box. */
export const ActivityClose = createContext<(options?: { focus?: boolean }) => void>(() => {})
export const useCloseActivity = () => useContext(ActivityClose)

/** Where a thing's own content is drawn: in the panel its strip or chip opens, or in the strip itself, which has said what it is. */
export const ActivityPlace = createContext<'panel' | 'strip'>('panel')

/** The panel buttons' size: 36 px, 44 where a finger presses them. */
export const panelButton = 'h-9 rounded-full px-4 text-[13px] has-[>svg]:px-3.5 pointer-coarse:h-11'

const toneLook: Record<ChipTone, string> = {
  plain: 'bg-ink/[0.06] text-ink',
  good: 'bg-online/15 text-online',
  attention: 'bg-needs-you-fill text-needs-you-ink',
  bad: 'bg-danger/10 text-danger'
}

/** A panel's heading: what it is, and in a line how it stands. */
export function PanelHeading({ icon: Icon, spins = false, tone = 'plain', title, note, children }: { icon: LucideIcon; spins?: boolean; tone?: ChipTone; title: string; note: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', toneLook[tone])}>
        <Icon className={cn('size-[17px]', spins && 'animate-spin motion-reduce:animate-none')} strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[14px] leading-5 font-semibold [overflow-wrap:anywhere]">{title}</h3>
        <p role="status" className="text-[12px] leading-4 text-secondary-ink">
          {note}
        </p>
      </div>
      {children}
    </div>
  )
}

/** A notice in full: what happened, what comes next, and the one thing to do about it. */
export function NoticePanel({ icon, spins, tone, title, note, problem, action, children }: { icon: LucideIcon; spins?: boolean; tone?: ChipTone; title: string; note: ReactNode; problem?: string | null; action?: ChipAction; children?: ReactNode }) {
  // A strip has the words, so what's left of a notice you can put away is its ✕.
  if (useContext(ActivityPlace) === 'strip') {
    if (!action) return null
    return (
      <button type="button" className="status-dismiss" aria-label={action.spoken ?? action.label} title={action.label} disabled={action.disabled || action.busy} onClick={action.run}>
        <X aria-hidden="true" />
      </button>
    )
  }
  return (
    <section aria-label={title} className="flex flex-col gap-3 p-4 text-start text-ink">
      <PanelHeading icon={icon} spins={spins} tone={tone} title={title} note={note} />
      {children && <div className="text-[13.5px] leading-5 [overflow-wrap:anywhere]">{children}</div>}
      {problem && <p className="text-[13px] leading-5 text-danger [overflow-wrap:anywhere]">{problem}</p>}
      {action && (
        <div className="flex pt-1">
          <Button type="button" variant="secondary" aria-label={action.spoken} disabled={action.disabled || action.busy} onClick={action.run} className={cn(panelButton, 'bg-ink/[0.07] hover:bg-ink/[0.12]')}>
            {action.busy && <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {action.label}
          </Button>
        </div>
      )}
    </section>
  )
}
