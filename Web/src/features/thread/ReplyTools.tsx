/**
 * The tools behind a Bot's reply, as a tiny stack of their icons beside it. It opens onto what they
 * were. It says nothing by itself: a chat with a Bot reads as messages, not as a log.
 */
import { CircleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ReplyToolsUsed } from '@/features/thread/replyToolsModel'
import { Entry, UsedTools } from '@/features/thread/WorkEntries'
import '@/features/thread/replyTools.css'

export function ReplyTools({ used, className }: { used: ReplyToolsUsed; className?: string }) {
  const { icons, tools, failed, label, entries } = used
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          data-reply-tools=""
          className={cn(
            'reply-tools relative flex h-[18px] w-fit shrink-0 cursor-pointer items-center rounded-full text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:text-ink pointer-coarse:before:absolute pointer-coarse:before:-inset-x-3 pointer-coarse:before:-inset-y-[13px]',
            className
          )}
        >
          {icons.map((Icon, at) => (
            <span key={at} className="reply-tool grid size-[18px] place-items-center rounded-full bg-selection">
              <Icon aria-hidden="true" className="size-2.5" />
            </span>
          ))}
          {failed && <CircleAlert aria-hidden="true" className="reply-tools-failed ms-1 size-3 text-danger" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Tools used for this reply"
        // React passes these on to the message, whose own menu opens on a right-click or a long press.
        onContextMenu={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        className={cn('w-auto min-w-44 px-3.5 py-3 text-[13px] text-secondary-ink', entries ? 'max-w-[min(26rem,calc(100vw-1rem))]' : 'max-w-[min(18rem,calc(100vw-1rem))]')}
      >
        {entries ? (
          <div className="flex min-w-0 flex-col gap-3">
            {entries.map((entry) => (
              <Entry key={`${entry.kind}-${entry.id}`} entry={entry} showsTools />
            ))}
          </div>
        ) : (
          <UsedTools tools={tools} />
        )}
      </PopoverContent>
    </Popover>
  )
}
