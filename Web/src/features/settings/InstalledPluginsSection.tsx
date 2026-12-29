/**
 * Settings › Plugins: the plugins Hermes has installed for one Bot's profile. Turning one on lets
 * its code run on the gateway, and off takes its tools away, so each change is asked about first.
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { BotPicker } from '@/features/settings/BotPicker'
import { botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { SettingsActions, SettingsNote, SettingsSection } from '@/features/settings/parts'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { type InstalledPlugin, installedPlugins } from '@/model/apps/installedPlugins'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

const shownAtFirst = 8

/** `checks` goes up on the page's Check Again. */
export function InstalledPluginsSection({ gateway, checks }: { gateway: GatewayModel; checks: number }) {
  const { pick, change } = useSettingsQuery()
  const bots = botsOf(gateway)
  const bot = pick(bots)
  if (!bot) return null
  return (
    <div className="flex flex-col gap-3">
      <BotPicker bots={bots} bot={bot} onChange={(id) => change({ bot: id })} />
      <BotPlugins key={bot.id} gateway={gateway} bot={bot} checks={checks} />
    </div>
  )
}

function BotPlugins({ gateway, bot, checks }: { gateway: GatewayModel; bot: Contact; checks: number }) {
  const list = useModel(installedPlugins(gateway, bot))
  const online = gateway.linkState.kind === 'online'
  const [query, setQuery] = useState('')
  const [showsAll, setShowsAll] = useState(false)
  const [asked, setAsked] = useState<InstalledPlugin | null>(null)
  const [asks, setAsks] = useState(false)
  useEffect(() => {
    if (online) void list.refresh()
  }, [list, online, checks])

  const found = list.items.filter((item) => matchesSearch(query, item.name, item.key, item.description))
  const shown = showsAll || query.trim() ? found : found.slice(0, shownAtFirst)
  const on = list.items.filter((item) => item.enabled).length
  // The words stay as they were while the question fades away.
  const verb = asked?.enabled ? 'Turn Off' : 'Turn On'

  return (
    <>
      {list.items.length > shownAtFirst && <SearchField label="Search plugins" value={query} onChange={setQuery} />}
      <SettingsSection title={list.items.length > 0 ? `Hermes plugins · ${on} of ${list.items.length} on` : 'Hermes plugins'} footer={`Installed on the gateway. These switches are for ${bot.name}.`}>
        {list.phase === 'loading' && (online ? <SettingsSkeleton label="Loading plugins" rows={5} /> : <SettingsNote>Plugins load when the gateway is back online.</SettingsNote>)}
        {list.phase === 'ready' && list.items.length === 0 && <SettingsNote>No plugins installed.</SettingsNote>}
        {list.items.length > 0 && found.length === 0 && <SettingsNote role="status">No plugins match “{query.trim()}”.</SettingsNote>}
        {shown.map((item) => (
          <PluginItem
            key={item.key}
            item={item}
            busy={list.busy === item.key}
            disabled={!online || list.busy !== null}
            ask={() => {
              setAsked(item)
              setAsks(true)
            }}
          />
        ))}
        {shown.length < found.length && (
          <SettingsActions>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
              Show All {found.length} Plugins
            </Button>
          </SettingsActions>
        )}
        {list.notice && <SettingsNote role="status" tone="ink">{list.notice}</SettingsNote>}
        {list.error && (
          <div>
            <SettingsNote role="alert" tone="danger">
              {list.error}
            </SettingsNote>
            <SettingsActions>
              <Button type="button" variant="outline" size="sm" disabled={!online || list.busy !== null} onClick={() => void list.refresh()}>
                Try Again
              </Button>
            </SettingsActions>
          </div>
        )}
      </SettingsSection>
      {asked && (
        <Confirm
          open={asks}
          onOpenChange={setAsks}
          title={`${verb} ${asked.name}?`}
          message={asked.enabled ? `${bot.name} loses what this plugin adds. You can turn it on again here.` : `Its code runs on your gateway with Hermes’s permissions, for ${bot.name}. Turn on only a plugin you trust.`}
          verb={verb}
          onConfirm={() => {
            // The row as it is now: the list may have reloaded while the question was open.
            const current = list.items.find((item) => item.key === asked.key)
            if (current && current.enabled === asked.enabled) void list.setEnabled(current, !asked.enabled)
          }}
        />
      )}
    </>
  )
}

function PluginItem({ item, busy, disabled, ask }: { item: InstalledPlugin; busy: boolean; disabled: boolean; ask: () => void }) {
  const facts = [item.version && `Version ${item.version}`, item.bundled && 'Comes with Hermes'].filter(Boolean).join(' · ')
  return (
    <div className="flex min-h-14 items-center gap-3 px-3.5 py-2 text-[14px]">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="truncate text-ink">
          {item.name}
        </span>
        {item.description && (
          <span dir="auto" className="line-clamp-2 text-[12.5px] leading-snug text-secondary-ink">
            {item.description}
          </span>
        )}
        {facts && <span className="text-[12px] text-secondary-ink">{facts}</span>}
      </div>
      {busy ? (
        <LoaderCircle role="status" aria-label={`Changing ${item.name}`} className="size-4 animate-spin text-secondary-ink" />
      ) : item.canToggle ? (
        <Switch aria-label={item.name} checked={item.enabled} disabled={disabled} onCheckedChange={ask} className="shrink-0" />
      ) : (
        <span className="text-[13px] text-secondary-ink">{item.enabled ? 'On' : 'Off'}</span>
      )}
    </div>
  )
}
