/** The open session's model, thinking and context, from its own header. Every change is this session's alone. */
import { ChevronsUpDown } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ContextGauge, ThinkingControl } from '@/features/composer/ChatModelSection'
import { fillingPercent, shortModel, thinkingOf } from '@/features/composer/modelChoices'
import { ChatModelIcon, ModelButton, ModelLabel, type ModelPicking, useModelPicking } from '@/features/composer/ModelPicker'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ChatModel } from '@/model/chat/chatModel'
import { useThread } from '@/model/react'
import { chatWarningText } from '@/model/usage/planLimit'

export function SessionModel({ contactId }: { contactId: string }) {
  const thread = useThread(contactId)
  return thread?.model ? <ModelPopover thread={thread} model={thread.model} /> : null
}

function ModelPopover({ thread, model }: { thread: ChatThread; model: ChatModel }) {
  // Its questions sit outside the popover, which closes as one opens.
  const picking = useModelPicking(thread)
  const context = thread.usage?.context
  const filling = !!context && context.percent >= fillingPercent
  const name = shortModel(model.name)
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title="Model, thinking and context for this session"
            aria-label={`Model and context: ${name}`}
            aria-description={context ? `Context ${context.percent} percent full` : undefined}
            className="flex h-9 max-w-[40%] shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] text-secondary-ink outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:bg-ink/5 motion-safe:transition-colors pointer-coarse:h-11"
          >
            <ChatModelIcon thread={thread} model={model} size={20} />
            <bdi className="truncate">{name}</bdi>
            {/* Only worth the room once it matters. */}
            {filling && <span className="shrink-0 text-needs-you-ink tabular-nums">{context.percent}%</span>}
            <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" aria-label="Model and context" className="w-[min(376px,calc(100vw-24px))] bg-floating p-4 shadow-float">
          <Controls thread={thread} model={model} picking={picking} />
        </PopoverContent>
      </Popover>
      {picking.alerts}
    </>
  )
}

/** The phone's, opened from the title's menu. */
export function SessionModelSheet({ contactId, open, onOpenChange }: { contactId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const thread = useThread(contactId)
  return thread?.model ? <ModelSheet thread={thread} model={thread.model} open={open} onOpenChange={onOpenChange} /> : null
}

function ModelSheet({ thread, model, open, onOpenChange }: { thread: ChatThread; model: ChatModel; open: boolean; onOpenChange: (open: boolean) => void }) {
  const picking = useModelPicking(thread)
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-[18px] bg-floating p-0 pb-[max(16px,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>Model and context</SheetTitle>
            <SheetDescription className="sr-only">Changes this session only.</SheetDescription>
          </SheetHeader>
          <Controls thread={thread} model={model} picking={picking} phone />
        </SheetContent>
      </Sheet>
      {picking.alerts}
    </>
  )
}

function Controls({ thread, model, picking, phone = false }: { thread: ChatThread; model: ChatModel; picking: ModelPicking; phone?: boolean }) {
  // Only the Bots' Make Default uses these names, and a session has none.
  const button = <ModelButton thread={thread} model={model} agentName="this session" agentDefault={undefined} picking={picking} asRow={phone} />
  const context = thread.usage?.context
  const inset = phone && 'px-3.5'
  return (
    <div className="flex flex-col gap-4 text-[14px] text-ink">
      {phone ? button : <div className="flex items-center gap-3"><ModelLabel thread={thread} model={model} />{button}</div>}
      {/* From 90%, where the model is changed; above the message box it waits until it's urgent. */}
      {thread.planLimitWarning && <p className={cn('text-[12.5px] leading-snug text-needs-you-ink', inset)}>{chatWarningText(thread.planLimitWarning, 'Hermes')}</p>}
      {thinkingOf(thread.modelProviders, model).kind !== 'none' && <div className={cn(inset)}><ThinkingControl thread={thread} model={model} agentName="this session" /></div>}
      {thread.usage && context && <div className={cn(inset)}><ContextGauge thread={thread} usage={thread.usage} context={context} /></div>}
      <p className={cn('text-[12px] leading-4 text-secondary-ink', inset)}>Changes apply to this session only.</p>
    </div>
  )
}
