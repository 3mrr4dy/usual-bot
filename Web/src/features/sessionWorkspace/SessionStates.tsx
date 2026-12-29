/** What Sessions shows while there is no list, or no chat, to show. */
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { ChatSkeleton } from '@/features/thread/ChatSkeleton'

const widths = ['68%', '46%', '82%', '57%', '74%', '39%']

/** The outline of a list. It waits a moment before it shows, so a quick read never flickers. */
export function SessionListSkeleton() {
  return (
    <div role="status" aria-label="Loading sessions…" className="chat-skeleton pt-4">
      {widths.map((width, index) => (
        <div key={index} aria-hidden="true" className="flex min-h-9 items-center px-3 pointer-coarse:min-h-11">
          <span className="h-3 rounded-full bg-ink/8" style={{ width }} />
        </div>
      ))}
    </div>
  )
}

/** Whole-pane states of an address whose session isn't ready. A phone keeps its way back at the top throughout. */
export function SessionPlaceholder({ phone, loading, title, note, onRetry, onBack, children }: {
  phone: boolean
  loading: boolean
  title: string
  note?: ReactNode
  onRetry: () => void
  onBack: () => void
  /** Under the actions, such as an unsent draft. */
  children?: ReactNode
}) {
  return (
    <main aria-label={loading ? 'Opening session' : title} className="session-pane flex h-full min-w-0 flex-1 flex-col bg-pane text-ink">
      {phone && (
        <header className="flex h-[60px] shrink-0 items-center px-3">
          <IconButton label="Back to sessions" icon={ChevronLeft} size={44} look="plain" className="-ms-1.5 text-ink rtl:[&_svg]:scale-x-[-1]" onClick={onBack} />
        </header>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? <ChatSkeleton label="Opening session…" /> : (
          <div className="session-fade flex min-h-full flex-col items-center justify-center px-6 py-10 text-center">
            <div role="status" className="max-w-sm">
              <p className="text-[17px] leading-6 font-semibold text-balance">{title}</p>
              {note && <p dir="auto" className="mt-1.5 text-sm leading-5 wrap-anywhere text-secondary-ink">{note}</p>}
            </div>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button type="button" variant="secondary" className="pointer-coarse:h-11" onClick={onRetry}>Try again</Button>
              {!phone && <Button type="button" variant="ghost" className="pointer-coarse:h-11" onClick={onBack}>Back to sessions</Button>}
            </div>
            {children}
          </div>
        )}
      </div>
    </main>
  )
}
