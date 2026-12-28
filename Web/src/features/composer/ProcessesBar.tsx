/**
 * Port of UsualUI/Thread/ProcessesBar.swift.
 *
 * Background commands the Bot left running in this chat, as the contents of the activity popover:
 * each command with how long it's run and a Stop, and on a click what it printed last. The popover
 * owns the surface and closing. When a command ends its row goes, and the chat's line for it says
 * how it ended, as it does when a Stop fails. The Simple view says only that the Bot works in the
 * background, for how long, and Stop: a command reads as code, and Hermes doesn't say what one is for.
 */
import { ChevronDown, LoaderCircle, Square, Terminal, WifiOff } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PanelHeading } from '@/features/composer/ActivityPanel'
import { registerAboveComposer } from '@/features/composer/accessories'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { type BackgroundProcess, processesPlainSummary, processRunTime, processTail, processTitle } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'

export function ProcessesBar({ thread }: { thread: ChatThread }) {
  useModel(thread)
  const { advancedView } = useChatPreferences()
  const processes = thread.runningProcesses
  if (processes.length === 0) return null
  return (
    <section aria-label={advancedView ? 'Background commands' : processesPlainSummary} className="flex min-w-0 flex-col p-2 text-start">
      <div className="px-2 pt-2 pb-2">
        <PanelHeading icon={Terminal} title={processes.length === 1 ? 'Background command' : 'Background commands'} note={`${processes.length === 1 ? 'Running' : `${processes.length} running`}. You can keep chatting.`} />
      </div>
      {advancedView ? (
        <ul className="flex flex-col gap-0.5">
          {processes.map((process) => (
            <ProcessRow key={process.id} thread={thread} process={process} startsOpen={processes.length === 1} />
          ))}
        </ul>
      ) : (
        <PlainRow thread={thread} processes={processes} />
      )}
      {!thread.isAttached && (
        <p role="status" className="flex items-center gap-2 px-2 pt-2 pb-1 text-[12px] text-secondary-ink">
          <WifiOff aria-hidden="true" className="size-3.5 shrink-0" />
          Offline. Reconnect to your gateway to stop anything.
        </p>
      )}
    </section>
  )
}

function PlainRow({ thread, processes }: { thread: ChatThread; processes: readonly BackgroundProcess[] }) {
  const since = Math.min(...processes.map((process) => process.startedAt))
  return (
    <div className="flex min-h-11 items-center gap-2.5 px-2 py-1.5">
      <PulsingDot />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] leading-snug text-ink">{processesPlainSummary}</span>
        <RunTime since={since} />
      </span>
      <StopButton
        label="Stop what’s running in the background"
        hint="Stops what’s running in the background. The Bot is told it was stopped."
        attached={thread.isAttached}
        stopping={processes.every((process) => thread.stoppingProcesses.has(process.id))}
        onStop={() => {
          for (const process of processes) thread.stopProcess(process.id)
        }}
      />
    </div>
  )
}

/** One command: what it is, how long it's run and Stop, and on a click all of it with the last lines it printed. */
function ProcessRow({ thread, process, startsOpen }: { thread: ChatThread; process: BackgroundProcess; startsOpen: boolean }) {
  const [open, setOpen] = useState(startsOpen)
  const detailId = useId()
  const title = processTitle(process) || 'Unnamed command'
  const tail = processTail(process.output)
  return (
    <li className="min-w-0">
      <div className="flex items-center gap-1 rounded-[10px] pe-2 transition-colors hover:bg-selection motion-reduce:transition-none">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          aria-description="Shows or hides the whole command and what it printed last"
          onClick={() => setOpen(!open)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <PulsingDot />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {/* A command reads left to right in any language, but sits on the reader's side. */}
            <span dir="ltr" className="truncate font-mono text-[12.5px] text-ink in-[[dir=rtl]]:text-right">
              {title}
            </span>
            <RunTime since={process.startedAt} />
          </span>
          <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 text-secondary-ink transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
        <StopButton
          label={`Stop ${title}`}
          hint="Stops this command. The Bot is told it was stopped."
          attached={thread.isAttached}
          stopping={thread.stoppingProcesses.has(process.id)}
          onStop={() => thread.stopProcess(process.id)}
        />
      </div>
      {open && (
        <div
          id={detailId}
          role="region"
          aria-label={`Output of ${title}`}
          tabIndex={0}
          dir="ltr"
          className="mx-2 mt-1 mb-2 max-h-48 overflow-y-auto overscroll-contain rounded-[10px] bg-code-fill px-3 py-2.5 text-left font-mono text-[11.5px] leading-[1.5] outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {process.command.trim() !== '' && <pre className="font-mono wrap-anywhere whitespace-pre-wrap text-ink">{process.command.trim()}</pre>}
          {tail ? (
            <pre className="mt-1.5 font-mono wrap-anywhere whitespace-pre-wrap text-secondary-ink first:mt-0">{tail}</pre>
          ) : (
            <p className="mt-1.5 font-sans text-[12px] text-secondary-ink first:mt-0">Nothing printed yet</p>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * Stays focusable while it can't act: a disabled button drops the focus out of the popover, which
 * then misses Escape, and can't show why it's off.
 */
function StopButton({ label, hint, attached, stopping, onStop }: { label: string; hint: string; attached: boolean; stopping: boolean; onStop: () => void }) {
  const off = stopping || !attached
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={stopping ? `${label}: stopping` : label}
          aria-disabled={off}
          aria-busy={stopping}
          onClick={() => {
            if (!off) onStop()
          }}
          className={cn(
            'relative flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 text-[12px] font-medium text-ink transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2',
            off ? 'cursor-default text-secondary-ink' : 'cursor-pointer hover:border-danger/40 hover:text-danger',
            !attached && 'opacity-50'
          )}
        >
          {stopping ? <LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" /> : <Square aria-hidden="true" className="size-2.5 fill-current" />}
          {stopping ? 'Stopping' : 'Stop'}
        </button>
      </TooltipTrigger>
      <TooltipContent>{!attached ? 'Reconnect to your gateway to stop it' : stopping ? 'Stopping…' : hint}</TooltipContent>
    </Tooltip>
  )
}

/** How long a command has run, kept current between the gateway's reads. */
function RunTime({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return <span className="truncate text-[12px] text-secondary-ink tabular-nums">{processRunTime(Math.max(0, now - since) / 1000)}</span>
}

/** The sidebar's working dot and its ring, so the row reads as the same thing still going on. */
function PulsingDot() {
  return (
    <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
      <span className="relative inline-block size-2">
        <span className="working-pulse bg-online" />
        <span className="absolute inset-0 rounded-full bg-online" />
      </span>
    </span>
  )
}

// After background tasks and before side questions, as Composer.swift orders them.
registerAboveComposer({
  id: 'processes',
  order: 35,
  shows: ({ thread }) => thread.runningProcesses.length > 0,
  render: ({ thread }) => <ProcessesBar thread={thread} />
})
