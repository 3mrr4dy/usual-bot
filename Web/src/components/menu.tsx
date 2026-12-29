/**
 * One menu, two ways in: right-click (or touch and hold) and a ⋯ button, as agreed for the web.
 * A menu is written once as `MenuEntry`s and drawn by `ContextMenuEntries` or `DropdownMenuEntries`.
 * Its rows have icons only when all of them do: a gap where some rows have one reads as a mistake.
 */
import { Check, type LucideIcon } from 'lucide-react'
import {
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export type MenuEntry =
  | { kind: 'item'; label: string; icon?: LucideIcon; onSelect: () => void; disabled?: boolean; destructive?: boolean; checked?: boolean; detail?: string }
  | { kind: 'separator' }
  /** A line of words that does nothing, such as why the items above are off. */
  | { kind: 'note'; label: string }
  /** A row of short choices side by side, such as reactions: an emoji, or an icon with its label for screen readers. */
  | { kind: 'choices'; label: string; entries: Extract<MenuEntry, { kind: 'item' }>[] }
  | { kind: 'sub'; label: string; icon?: LucideIcon; entries: MenuEntry[]; disabled?: boolean }

export const separator: MenuEntry = { kind: 'separator' }

/** Drops separators at either end and doubled ones, left by items that didn't apply. */
export function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const entry of entries) {
    if (entry.kind === 'separator' && (out.length === 0 || out[out.length - 1].kind === 'separator')) continue
    out.push(entry)
  }
  while (out.length && out[out.length - 1].kind === 'separator') out.pop()
  return out
}

/** Related actions as one submenu; a single one stays a row of its own, so it's never a level deeper for nothing. */
export function submenu(label: string, icon: LucideIcon, entries: MenuEntry[]): MenuEntry[] {
  const inside = tidy(entries)
  return inside.length > 1 ? [{ kind: 'sub', label, icon, entries: inside }] : inside
}

type ItemEntry = Extract<MenuEntry, { kind: 'item' }>

/** The same parts, from whichever menu is drawing. */
const contextParts = {
  Item: ContextMenuItem,
  Label: ContextMenuLabel,
  Separator: ContextMenuSeparator,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent
}
const dropdownParts: typeof contextParts = {
  Item: DropdownMenuItem,
  Label: DropdownMenuLabel,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent
}

export function ContextMenuEntries({ entries }: { entries: MenuEntry[] }) {
  return <Entries entries={entries} parts={contextParts} />
}

export function DropdownMenuEntries({ entries }: { entries: MenuEntry[] }) {
  return <Entries entries={entries} parts={dropdownParts} />
}

/** Whether every row of a menu has an icon, so they line up. */
export function showsIcons(entries: MenuEntry[]): boolean {
  const rows = entries.filter((entry) => entry.kind === 'item' || entry.kind === 'sub')
  return rows.length > 0 && rows.every((row) => row.icon !== undefined)
}

function Entries({ entries, parts }: { entries: MenuEntry[]; parts: typeof contextParts }) {
  const icons = showsIcons(entries)
  return (
    <>
      {tidy(entries).map((entry, index) => {
        switch (entry.kind) {
          case 'separator':
            return <parts.Separator key={index} />
          case 'note':
            return (
              <parts.Label key={index} className="max-w-64 pt-1 pb-1.5 font-normal whitespace-normal">
                {entry.label}
              </parts.Label>
            )
          case 'choices':
            return (
              <div key={index} role="group" aria-label={entry.label} className="flex gap-0.5">
                {entry.entries.map((one) => (
                  <parts.Item
                    key={one.label}
                    aria-label={one.checked ? `${one.label}, chosen` : one.label}
                    title={one.icon && one.label}
                    disabled={one.disabled}
                    onSelect={one.onSelect}
                    className={cn('size-8 min-h-0 justify-center gap-0 rounded-full p-0 text-[17px] pointer-coarse:size-11', one.checked && 'bg-accent')}
                  >
                    {one.icon ? <one.icon aria-hidden="true" /> : one.label}
                  </parts.Item>
                ))}
              </div>
            )
          case 'sub':
            return (
              <parts.Sub key={index}>
                <parts.SubTrigger disabled={entry.disabled}>
                  {icons && entry.icon && <entry.icon aria-hidden="true" />}
                  <span className="min-w-0 truncate">{entry.label}</span>
                </parts.SubTrigger>
                <parts.SubContent>
                  <Entries entries={entry.entries} parts={parts} />
                </parts.SubContent>
              </parts.Sub>
            )
          default:
            return (
              <parts.Item key={index} disabled={entry.disabled} variant={entry.destructive ? 'destructive' : 'default'} onSelect={entry.onSelect}>
                <ItemWords entry={entry} icon={icons} />
              </parts.Item>
            )
        }
      })}
    </>
  )
}

function ItemWords({ entry, icon }: { entry: ItemEntry; icon: boolean }) {
  const Icon = icon ? entry.icon : undefined
  return (
    <>
      {Icon && <Icon aria-hidden="true" />}
      <span className="flex min-w-0 flex-col">
        {/* A section or chat you named in Arabic keeps its own order beside the English ones. */}
        <span dir="auto" className="truncate">
          {entry.label}
        </span>
        {entry.detail && <span className="line-clamp-3 text-[12.5px] leading-4 text-secondary-ink">{entry.detail}</span>}
      </span>
      {entry.checked && (
        <>
          <span className="sr-only">, chosen</span>
          <Check className="ms-auto text-current" aria-hidden="true" />
        </>
      )}
    </>
  )
}
