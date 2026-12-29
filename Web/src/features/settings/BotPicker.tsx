/** Which Bot a Settings page is about, and the buttons that switch between parts of a page. */
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'

export function BotPicker({ bots, bot, onChange }: { bots: Contact[]; bot: Contact; onChange: (id: string) => void }) {
  return (
    <Select value={bot.id} onValueChange={onChange}>
      <SelectTrigger aria-label="Bot" className="h-14! w-full rounded-xl bg-surface px-3.5 text-[15px]">
        <SelectValue>
          <BotName bot={bot} size={32} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start">
        {bots.map((item) => (
          <SelectItem key={item.id} value={item.id} textValue={item.name}>
            <BotName bot={item} size={24} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function BotName({ bot, size }: { bot: Contact; size: number }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <AgentAvatar contact={bot} size={size} showsStatus={false} />
      <span dir="auto" className="truncate">
        {bot.name}
      </span>
    </span>
  )
}

export function PartPicker<T extends string>({ label, parts, value, onChange }: { label: string; parts: ReadonlyArray<{ id: T; title: string }>; value: T; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl bg-bubble p-1">
      {parts.map(({ id, title }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={cn(
            'min-h-9 flex-1 cursor-pointer rounded-lg px-2 text-[13.5px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
            value === id ? 'bg-pane text-ink' : 'text-secondary-ink hover:text-ink'
          )}
        >
          {title}
        </button>
      ))}
    </div>
  )
}
