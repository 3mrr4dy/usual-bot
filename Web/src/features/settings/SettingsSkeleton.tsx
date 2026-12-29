/** Rows where a list is about to be. `ui-busy` holds it back, so a quick load shows none. */
import { Skeleton } from '@/components/ui/skeleton'

export function SettingsSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label}>
      <div aria-hidden="true" className="ui-busy flex flex-col">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex min-h-14 items-center gap-3 px-3.5">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
