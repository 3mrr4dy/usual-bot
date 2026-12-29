/** The Apps page's tiles, one or two across by the room there is: an icon, its name and a line on it, with one action beside. */
import type { ReactNode } from 'react'
import { useId } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { ServiceIcon } from '@/features/apps/ServiceIcon'
import { cn } from '@/lib/utils'

const grid = 'grid grid-cols-1 gap-2 @md:grid-cols-2'

export function AppTiles({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <ul className={grid}>{children}</ul>
    </div>
  )
}

export function AppTile({ service, title, icon, label, detail, isProblem = false, quiet = false, onOpen, children }: {
  service: string
  title: string
  icon?: LucideIcon
  /** The button's name, when it says more than the title. */
  label?: string
  detail?: string
  isProblem?: boolean
  /** Switched off. */
  quiet?: boolean
  onOpen: () => void
  children?: ReactNode
}) {
  const detailId = useId()
  return (
    <li className="relative flex min-h-[68px] min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-2.5 transition-colors duration-100 hover:bg-selection has-[[data-tile]:active]:bg-bubble">
      <ServiceIcon service={service} name={title} icon={icon} className={cn(quiet && 'opacity-55')} />
      {/* The whole tile opens it; what's beside sits above. */}
      <button
        type="button"
        data-tile=""
        aria-label={label}
        aria-describedby={detail ? detailId : undefined}
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-start outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        <span dir="auto" className={cn('w-full truncate text-start text-[14px] font-medium', quiet ? 'text-secondary-ink' : 'text-ink')}>
          {title}
        </span>
        {detail && (
          // A problem shows whole: it says what to do next.
          <span id={detailId} dir="auto" className={cn('w-full text-start text-[12.5px] leading-snug', isProblem ? 'text-danger [overflow-wrap:anywhere]' : 'line-clamp-2 text-secondary-ink')}>
            {detail}
          </span>
        )}
      </button>
      {children && <span className="relative z-10 flex shrink-0 items-center">{children}</span>}
    </li>
  )
}

export function AppTilesLoading({ label, count = 4 }: { label: string; count?: number }) {
  return (
    <div role="status" aria-label={label} className="@container">
      <div aria-hidden="true" className={cn('ui-busy', grid)}>
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-border bg-surface px-3">
            <Skeleton className="size-10 shrink-0 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
