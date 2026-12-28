/** Ongoing work belongs to the conversation. Keep the box in place while inspecting any of it. */
import { CircleCheck, CirclePause, GitBranch, Hourglass, Layers, ListEnd, type LucideIcon, MessageCircle, Target, Terminal, TriangleAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { goalSpoken, goalTitle } from '@/features/thread/goalWording'
import type { ChatThread } from '@/model/chat/ChatThread'
import { cn } from '@/lib/utils'
import type { ComposerBar } from './ComposerBars'
import './activityRow.css'

interface Summary {
  icon: LucideIcon
  label: string
  count?: string | number
  title: string
  attention?: boolean
  done?: boolean
}

function summary(kind: string, thread: ChatThread): Summary | null {
  switch (kind) {
    case 'goal': {
      const { goal, goalPhase: phase } = thread
      if (!goal || !phase) return null
      const active = phase === 'working' || phase === 'waiting'
      return {
        label: goalTitle(phase),
        icon: phase === 'done' ? CircleCheck : phase === 'waiting' ? Hourglass : active ? Target : CirclePause,
        count: active && goal.turnsAllowed > 0 ? `${goal.turnsUsed}/${goal.turnsAllowed}` : undefined,
        title: goalSpoken(goal, phase, !thread.isAttached),
        done: phase === 'done'
      }
    }
    case 'queue': {
      const queue = thread.queuedOnGateway
      const held = queue.filter((message) => message.isHeld || thread.isHeldByStop(message)).length
      const label = held ? 'Held' : 'Queued'
      return {
        label, icon: held ? CirclePause : ListEnd, count: queue.length, attention: held > 0,
        title: held ? `Queued messages, ${held} held of ${queue.length}. Review before resuming.` : `Queued messages, ${queue.length}`
      }
    }
    case 'backgroundTasks': {
      const count = thread.backgroundTasks.length
      return { label: count === 1 ? 'Task' : 'Tasks', icon: Layers, count, title: count === 1 ? '1 background task' : `${count} background tasks` }
    }
    case 'processes': {
      const count = thread.runningProcesses.length
      return { label: count === 1 ? 'Process' : 'Processes', icon: Terminal, count, title: count === 1 ? '1 running process' : `${count} running processes` }
    }
    case 'branches': {
      const count = thread.branches.length
      return { label: count === 1 ? 'Branch' : 'Branches', icon: GitBranch, count, title: count === 1 ? '1 branch' : `${count} branches` }
    }
    case 'sideQuestions':
    case 'sideQuestionAnswered': {
      const count = thread.sideQuestions.length
      const failed = thread.sideQuestions.some((q) => q.answer.kind === 'failed')
      const ready = kind === 'sideQuestionAnswered'
      const label = failed ? 'Failed' : ready ? 'Answered' : 'Side question'
      return { label, icon: failed ? TriangleAlert : MessageCircle, count, title: `Side questions, ${count}. ${label}`, attention: failed, done: ready && !failed }
    }
    default:
      return null
  }
}

export interface Activity extends ComposerBar {
  summary: Summary
}

export function activityFor(bar: ComposerBar, thread: ChatThread): Activity | null {
  const info = summary(bar.kind, thread)
  return info ? { ...bar, summary: info } : null
}

/** Each trigger stays put when its neighbours change and closes with the chat. */
export function ActivityRow({ items, notice }: { items: Activity[]; notice?: ReactNode }) {
  const [selected, setSelected] = useState<string | null>(null)
  if (selected && !items.some((item) => item.key === selected)) setSelected(null)
  return (
    <div className="activity-row" data-composer-bar="" role="group" aria-label="Chat activity" data-busy-row={items.length > 3 || undefined}>
      <div className="activity-items">
        {items.map(({ key, node, summary: { icon: Icon, label, count, title, attention, done } }) => (
          <Popover key={key} open={selected === key} onOpenChange={(open) => setSelected((current) => open ? key : current === key ? null : current)}>
            <PopoverTrigger type="button" className="activity-button" aria-label={title} title={title}>
              <Icon aria-hidden="true" className={cn('size-[15px] shrink-0', attention && 'text-needs-you-ink', done && 'text-online')} />
              <span className={cn('activity-name', count === undefined && 'activity-state')}>{label}</span>
              {count !== undefined && <span className="activity-count">{count}</span>}
            </PopoverTrigger>
            <PopoverContent
              aria-label={title}
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={12}
              className="thin-scroll max-h-[min(55dvh,var(--radix-popover-content-available-height))] w-[min(400px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-[18px] bg-floating p-0 text-ink"
              // Reading the panel mustn't focus a Stop, Remove or Resume button.
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
              }}
            >
              {node}
            </PopoverContent>
          </Popover>
        ))}
      </div>
      {notice && <div className="activity-notice">{notice}</div>}
    </div>
  )
}
