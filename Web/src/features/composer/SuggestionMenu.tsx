/**
 * Port of `SuggestionMenu` in UsualUI/Thread/SlashMenu.swift: what matches what you're typing,
 * above the message box. Up and Down move the highlight, Return or Tab picks it, Escape closes the
 * menu; the pointer highlights too. Skills (✦) and commands (⌘) share the menu; the icon tells them
 * apart. It's a listbox the text box owns (`aria-activedescendant`), so focus stays in the box.
 * It floats over what's above the box, which stays where it is.
 */
import { Command, Sparkles } from 'lucide-react'
import { type CSSProperties, useEffect, useRef } from 'react'
import { shownDirection } from '@/features/composer/composerBidi'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { cn } from '@/lib/utils'
import { type Suggestion, suggestionId } from '@/features/composer/slash'
import '@/components/ui/surfaces.css'

/** Rows shown before the list scrolls, the last one cut in half to say there's more. */
const visibleRows = 6.5

export function suggestionOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`
}

export function SuggestionMenu({
  id,
  items,
  highlighted,
  highlight,
  pick
}: {
  id: string
  items: Suggestion[]
  highlighted: number
  highlight: (index: number) => void
  pick: (item: Suggestion) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  // Up and Down keep the highlighted row in view.
  useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(suggestionOptionId(id, highlighted))}`)?.scrollIntoView({ block: 'nearest' })
  }, [id, highlighted])
  const label = items[0]?.kind === 'mention' ? 'Room members' : 'Skills and commands'
  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      className="composer-menu ui-surface thin-scroll"
      style={{ '--rows': Math.min(items.length, visibleRows) } as CSSProperties}
      // Clicking a row mustn't take focus from the box.
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.map((item, index) => (
        <div
          key={suggestionId(item)}
          id={suggestionOptionId(id, index)}
          role="option"
          aria-selected={index === highlighted}
          className={cn('composer-menu-row flex cursor-pointer items-center gap-2.5 px-2.5', index === highlighted && 'bg-ink/8')}
          onMouseMove={() => index !== highlighted && highlight(index)}
          onClick={() => pick(item)}
        >
          {item.kind === 'command' ? <CommandRow item={item} /> : <MentionRow item={item} />}
        </div>
      ))}
    </div>
  )
}

function CommandRow({ item }: { item: Extract<Suggestion, { kind: 'command' }> }) {
  const { command } = item
  const Icon = command.kind === 'skill' ? Sparkles : Command
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
      <span className="sr-only">{command.kind === 'skill' ? 'Skill' : 'Command'}</span>
      {/* The name stays whole; the description gives way. */}
      <span className="shrink-0 text-[13.5px] font-semibold text-ink">{command.name}</span>
      <span dir={shownDirection(command.description)} className="min-w-0 truncate text-[13px] text-secondary-ink">{command.description}</span>
    </>
  )
}

function MentionRow({ item }: { item: Extract<Suggestion, { kind: 'mention' }> }) {
  const { mention } = item
  return (
    <>
      {mention.contact && <AgentAvatar contact={mention.contact} size={22} showsStatus={false} />}
      <span className="sr-only">Mention</span>
      <span className="shrink-0 text-[13.5px] font-semibold text-ink"><bdi>{mention.name}</bdi></span>
      <span className="min-w-0 truncate text-[13px] text-secondary-ink">@{mention.id}</span>
    </>
  )
}
