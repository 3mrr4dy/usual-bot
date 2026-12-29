/** Settings' search results: the setting, the page it's on, and a click to go there. */
import { Activity } from 'lucide-react'
import { settingsPages } from '@/features/settings/settingsPages'
import { findSettings, type SettingsEntry } from '@/features/settings/settingsIndex'
import { useActiveGateway } from '@/model/react'

/** Activity isn't one of Settings' pages, so its result says it leaves them. */
const activity = { title: 'Opens its own page', icon: Activity }

export function SettingsResults({ query, isPhone, open }: { query: string; isPhone: boolean; open: (entry: SettingsEntry) => void }) {
  const found = findSettings(query, isPhone, useActiveGateway())
  return (
    <div className="flex flex-col gap-0.5">
      <p role="status" className="px-3 py-1 text-[12px] text-secondary-ink">
        {found.length === 0 ? `No settings match “${query.trim()}”.` : found.length === 1 ? '1 setting' : `${found.length} settings`}
      </p>
      {found.map((entry) => {
        const page = settingsPages.find((item) => item.id === entry.page) ?? activity
        const Icon = page.icon
        return (
          <button
            key={entry.title}
            type="button"
            onClick={() => open(entry)}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-3 py-1.5 text-start outline-none hover:bg-bubble focus-visible:ring-2 focus-visible:ring-ring active:bg-selection"
          >
            <Icon aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" strokeWidth={1.75} />
            <span className="flex min-w-0 flex-col">
              <span className="text-[13.5px] leading-snug text-ink">{entry.title}</span>
              <span className="text-[12px] text-secondary-ink">{page.title}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
