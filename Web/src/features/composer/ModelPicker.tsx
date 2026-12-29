/**
 * Port of UsualUI/Thread/ModelPicker.swift (`ModelButton`, `ModelList`) and `ModelPicking` with
 * its alerts from ModelControls.swift: the chat's model as a button in the profile, opening a list
 * to pick from: the chat's provider first, the others folded, each one's models under who made
 * them, a search over all of it, and Make Default at the foot. A popover beside the profile; on a phone, a sheet from the bottom.
 */
import { BadgeCheck, Check, ChevronRight, ChevronsUpDown, Cpu, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { authorGroups, authorOf, sameNamed } from '@/features/composer/modelAuthors'
import { AuthorIcon, ProviderIcon } from '@/features/composer/modelMarks'
import { isBotDefault, type ModelGroup, modelGroups, shortModel } from '@/features/composer/modelChoices'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ChatModel, ModelSwitch } from '@/model/chat/chatModel'
import type { AgentDetails } from '@/model/contact'

interface Pick {
  model: string
  provider: string
  message: string
  /** Asked while making it the Bot's default, not while switching this chat. */
  asDefault: boolean
}

/** Switching a chat's model or saving it as the Bot's default can need a yes first (an expensive model) or fail. */
export function useModelPicking(thread: ChatThread) {
  const [confirming, setConfirming] = useState<Pick | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const settle = (result: ModelSwitch, pick: Omit<Pick, 'message'> | null) => {
    if (result.kind === 'needsConfirmation' && pick) setConfirming({ ...pick, message: result.message })
    else if (result.kind === 'failed') setProblem(result.message)
  }
  const switchTo = async (model: string, provider: string, confirmed = false) => {
    settle(await thread.setModel(model, provider, confirmed), { model, provider, asDefault: false })
  }
  const makeDefault = async (confirmed = false) => {
    const current = thread.model
    settle(await thread.makeModelDefault(confirmed), current ? { model: current.name, provider: current.provider, asDefault: true } : null)
  }
  const alerts = (
    <>
      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          {confirming && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{confirming.asDefault ? `Make ${shortModel(confirming.model)} the default?` : `Switch to ${shortModel(confirming.model)}?`}</AlertDialogTitle>
                <AlertDialogDescription>{confirming.message}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{confirming.asDefault ? 'Cancel' : `Keep ${shortModel(thread.model?.name ?? '')}`}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void (confirming.asDefault ? makeDefault(true) : switchTo(confirming.model, confirming.provider, true))}>
                  {confirming.asDefault ? 'Make Default' : 'Switch'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={problem !== null} onOpenChange={(open) => !open && setProblem(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Couldn’t change the model</AlertDialogTitle>
            <AlertDialogDescription>{problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
  return { switchTo, makeDefault, alerts }
}

export type ModelPicking = ReturnType<typeof useModelPicking>

interface ModelButtonProps {
  thread: ChatThread
  model: ChatModel
  agentName: string
  agentDefault: AgentDetails | undefined
  picking: ModelPicking
  /** The phone's profile: a whole row, its name and icon with the model as its value. */
  asRow?: boolean
}

/** The provider's name, or its ID until the catalogue has arrived. */
const providerName = (thread: ChatThread, slug: string) => thread.modelProviders.find((item) => item.slug === slug)?.name ?? slug

/** Who made the chat's model, as its icon. */
export function ChatModelIcon({ thread, model, size }: { thread: ChatThread; model: ChatModel; size: number }) {
  const provider = thread.modelProviders.find((item) => item.slug === model.provider) ?? { slug: model.provider, name: model.provider, models: [] }
  return <AuthorIcon author={authorOf(provider, model.name)} size={size} />
}

/** "Model" with who serves it: the same model can come from several. */
export function ModelLabel({ thread, model }: { thread: ChatThread; model: ChatModel }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      Model
      {model.provider && (
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-secondary-ink">
          <ProviderIcon slug={model.provider} name={providerName(thread, model.provider)} size={16} />
          <span className="sr-only">Served by</span>
          <bdi className="min-w-0 text-start leading-4 [overflow-wrap:anywhere]">{providerName(thread, model.provider)}</bdi>
        </span>
      )}
    </span>
  )
}

export function ModelButton({ asRow = false, ...props }: ModelButtonProps) {
  const [open, setOpen] = useState(false)
  const short = shortModel(props.model.name)
  if (asRow) {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Model: ${short}`}
          aria-description="Shows the models you can switch this chat to"
          className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-start text-[14px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <Cpu className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
          <ModelLabel thread={props.thread} model={props.model} />
          <span className="flex max-w-[60%] min-w-0 items-center gap-1.5 text-secondary-ink">
            <ChatModelIcon thread={props.thread} model={props.model} size={20} />
            <bdi className="truncate">{short}</bdi>
            <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
          </span>
        </button>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="h-[75dvh] gap-0 rounded-t-[18px] bg-floating p-0">
            <SheetHeader className="pb-0">
              <SheetTitle>Model</SheetTitle>
              <SheetDescription className="sr-only">The models you can switch this chat to.</SheetDescription>
            </SheetHeader>
            <ModelList {...props} dismiss={() => setOpen(false)} phone />
          </SheetContent>
        </Sheet>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" title="Model for this chat" aria-label={`Model: ${short}`} aria-description="Shows the models you can switch this chat to" className="max-w-52 gap-1.5 rounded-full ps-1.5">
          <ChatModelIcon thread={props.thread} model={props.model} size={20} />
          <bdi className="truncate">{short}</bdi>
          <ChevronsUpDown className="size-3.5 text-secondary-ink" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(340px,calc(100vw-24px))] overflow-hidden bg-floating p-0 shadow-float">
        <ModelList {...props} dismiss={() => setOpen(false)} phone={false} />
      </PopoverContent>
    </Popover>
  )
}

export function ModelList({ thread, agentName, agentDefault, picking, dismiss, phone }: Omit<ModelButtonProps, 'model' | 'asRow'> & { dismiss: () => void; phone: boolean }) {
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const list = useRef<HTMLDivElement>(null)
  // The one in use is in view as the list opens, however far down its provider's.
  useEffect(() => {
    const area = list.current
    const current = area?.querySelector<HTMLElement>('[aria-current]')
    if (!area || !current) return
    const below = current.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom
    if (below > 0) area.scrollTop += below + area.clientHeight / 2
  }, [])
  const model = thread.model
  if (!model) return null
  const groups = modelGroups(thread.modelProviders, model, query)
  // A session's pick is its own: it never becomes its profile's default.
  const ownOnly = thread.contactId?.startsWith('session:') === true
  const pick = (name: string, provider: string) => {
    dismiss()
    if (name === model.name && provider === model.provider) return
    void picking.switchTo(name, provider)
  }
  const searching = query.trim() !== ''
  const row = (name: string, provider: string, showsId = false) => {
    const selected = name === model.name && provider === model.provider
    return (
      <button
        key={`${provider}/${name}`}
        type="button"
        aria-current={selected ? 'true' : undefined}
        title={name}
        onClick={() => pick(name, provider)}
        className={cn(
          'flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2 py-1.5 text-start text-[13px] text-ink outline-none hover:bg-ink/8 focus-visible:bg-ink/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-safe:transition-colors motion-safe:duration-100 pointer-coarse:min-h-11',
          selected && 'bg-ink/8 font-medium'
        )}
      >
        <Check className={cn('size-3.5 shrink-0', !selected && 'opacity-0')} aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <bdi className="truncate text-start">{shortModel(name)}</bdi>
          {showsId && <bdi className="truncate text-start text-[11.5px] font-normal text-secondary-ink">{name}</bdi>}
        </span>
        {isBotDefault(agentDefault, name, provider) && <span className="max-w-[45%] shrink-0 truncate text-[11px] font-normal text-secondary-ink">{agentName}’s default</span>}
      </button>
    )
  }
  const section = ({ provider, models }: ModelGroup) => {
    const isCurrent = provider.slug === model.provider
    const folds = !isCurrent && !searching
    const isOpen = !folds || opened.has(provider.slug)
    const toggle = () =>
      setOpened((before) => {
        const next = new Set(before)
        if (!next.delete(provider.slug)) next.add(provider.slug)
        return next
      })
    const header = (
      <>
        <ProviderIcon slug={provider.slug} name={provider.name} />
        <bdi className={cn('min-w-0 flex-1 truncate text-start text-[13px] font-semibold', isCurrent ? 'text-ink' : 'text-secondary-ink')}>{provider.name}</bdi>
      </>
    )
    const look = 'sticky -top-1.5 z-10 flex min-h-9 w-full items-center gap-2 rounded-[8px] bg-floating px-2 py-1.5 text-start text-[11.5px] text-secondary-ink'
    const makers = isOpen ? authorGroups(provider, models, isCurrent ? model.name : undefined) : []
    const twins = isOpen ? sameNamed(models) : new Set<string>()
    return (
      <div key={provider.slug} role="group" aria-label={provider.name} className="not-first:mt-1">
        {folds ? (
          <button type="button" onClick={toggle} aria-expanded={isOpen} className={cn(look, 'cursor-pointer outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11')}>
            {header}
            <span className="shrink-0">{models.length === 1 ? '1 model' : `${models.length} models`}</span>
            <ChevronRight className={cn('size-3.5 shrink-0 motion-safe:transition-transform motion-safe:duration-150', isOpen ? 'rotate-90' : 'rtl:-scale-x-100')} aria-hidden="true" />
          </button>
        ) : (
          <div className={look}>
            {header}
            {isCurrent && <span className="shrink-0">In use</span>}
          </div>
        )}
        {makers.map(({ author, models: made }) => (
          <div key={author.id} role="group" aria-label={author.name}>
            {/* With one maker, the provider's own name says enough. */}
            {makers.length > 1 && (
              <div className="flex items-center gap-1.5 px-2 pt-2 pb-1 text-[12px] text-secondary-ink">
                <AuthorIcon author={author} size={18} />
                <bdi>{author.name}</bdi>
              </div>
            )}
            {made.map((name) => row(name, provider.slug, twins.has(name)))}
          </div>
        ))}
      </div>
    )
  }
  /** Up and Down go through the list, from the search field too. */
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.nativeEvent.isComposing) return
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-search], [data-models] button')]
    const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return (
    <div onKeyDown={step} className={cn('flex min-h-0 flex-col', phone && 'flex-1')}>
      <label className="m-2 flex items-center gap-1.5 rounded-full bg-ink/8 px-2.5 py-[7px] focus-within:ring-2 focus-within:ring-ring pointer-coarse:py-2.5">
        <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          data-search=""
          dir="auto"
          placeholder="Search models"
          aria-label="Search models"
          autoFocus={!phone}
          className="min-w-0 flex-1 bg-transparent text-[13px] pointer-coarse:text-[16px] text-ink outline-none placeholder:text-secondary-ink"
        />
      </label>
      <div className="border-t border-border" />
      <div ref={list} data-models="" role="group" aria-label="Models" className={cn('thin-scroll relative overflow-y-auto p-1.5', phone ? 'min-h-0 flex-1' : 'max-h-[360px]')}>
        {thread.modelProviders.length === 0 ? (
          // The catalogue hasn't arrived (or can't): the current model, at least.
          row(model.name, model.provider)
        ) : groups.length === 0 ? (
          <p role="status" className="p-2.5 text-[13px] text-secondary-ink [overflow-wrap:anywhere]">
            No models match “<bdi>{query.trim()}</bdi>”.
          </p>
        ) : (
          groups.map(section)
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-border p-2.5">
        <span className="flex-1 text-[11.5px] text-secondary-ink">Changes this {ownOnly ? 'session' : 'chat'} only</span>
        {ownOnly ? null : isBotDefault(agentDefault, model.name, model.provider) ? (
          <span className="flex items-center gap-1 truncate text-[11.5px] text-secondary-ink">
            <BadgeCheck className="size-3.5" aria-hidden="true" />
            {agentName}’s Default
          </span>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2.5 text-[12px]"
            title={`Use ${shortModel(model.name)} in ${agentName}’s other chats, routines and rooms too`}
            onClick={() => {
              dismiss()
              void picking.makeDefault()
            }}
          >
            Make Default for {agentName}
          </Button>
        )}
      </div>
    </div>
  )
}
