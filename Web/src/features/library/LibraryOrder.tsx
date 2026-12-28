/** Sorting and date range apply to the current set of chats, search words and file types together. */
import { ListFilter } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { defaults, type LibraryOptions } from './libraryGroups'

const menus = [
  { key: 'sort', label: 'Sort by', choices: ['Date', 'Name'] },
  { key: 'order', label: 'Order', choices: ['Ascending', 'Descending'] },
  { key: 'period', label: 'Filter', choices: ['All dates', 'Today', 'Last 7 days', 'Older'] }
] as const

export function LibraryOrder({ value, change }: { value: LibraryOptions; change: (options: LibraryOptions) => void }) {
  const changed = menus.some(({ key }) => value[key] !== defaults[key])
  const description = `${value.sort}, ${value.order}, ${value.period}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label="Sort and filter"
          tip={description}
          aria-description={description}
          icon={ListFilter}
          look="plain"
          className={changed ? 'bg-selection text-ink' : undefined}
          size={36}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[202px]">
        {menus.map(({ key, label, choices }) => (
          <DropdownMenuSub key={key}>
            <DropdownMenuSubTrigger className="[&>svg]:ms-0">
              {label}
              <span className="ms-auto text-secondary-ink">{value[key] === 'All dates' ? '' : value[key]}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={value[key]} onValueChange={(next) => change({ ...value, [key]: next })}>
                {choices.map((choice) => <DropdownMenuRadioItem key={choice} value={choice}>{choice}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
