/**
 * Port of UsualUI/Settings/SettingsView.swift: preferences for this browser and, beyond the Mac's,
 * what each Bot can use (Bots, Connections), from the lists its profile shows.
 *
 * On wide screens a list of pages sits beside a scrolling grouped form.
 * A phone is iPhone's: the gateways first (the one in use opens Connection, another switches
 * to it), what's Hermes's with them, then the other pages, and About at the end. The shell shows it at
 * `/settings/:tab` over the app, with its close button and Esc. Plugins is a tab here; the Mac opens
 * it as a sheet from the sidebar's puzzle piece, which here opens this tab.
 */
import { Tabs as TabsPrimitive } from 'radix-ui'
import { Check, ChevronLeft, ChevronRight, Plus, Server } from 'lucide-react'
import { Fragment, type ReactNode, useLayoutEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { settingsPath, useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { parseRoute } from '@/features/shell/routes'
import { gatewayName, linkDotClass, NewsDot } from '@/features/sidebar/GatewayStatusButton'
import { NotificationSettings } from '@/features/notifications/NotificationSettings'
import { AboutSection } from '@/features/settings/About'
import { BotsSettings } from '@/features/settings/BotsSettings'
import { keepsPlace } from '@/features/settings/botSettings'
import { ConnectionSettings, connectionStatus, useGatewayChange } from '@/features/settings/ConnectionSettings'
import { ConnectionsSettings } from '@/features/settings/ConnectionsSettings'
import { GeneralSettings } from '@/features/settings/GeneralSettings'
import { MemorySettings } from '@/features/settings/MemorySettings'
import { PluginsSettings } from '@/features/settings/PluginsSettings'
import { SearchField } from '@/features/settings/SearchField'
import type { SettingsEntry } from '@/features/settings/settingsIndex'
import { type SettingsPage, settingsPages } from '@/features/settings/settingsPages'
import { SettingsResults } from '@/features/settings/SettingsSearch'
import { SkillsSettings } from '@/features/settings/SkillsSettings'
import { UsageSettings } from '@/features/usage/UsageSettings'
import { VoiceSettings } from '@/features/voice/VoiceSettings'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import { cn } from '@/lib/utils'
import { useActiveGateway, useApp } from '@/model/react'
import './settings.css'

/** The page an address names; anything else is General (or, on a phone, the list). */
export function settingsPageOf(tab: string | null): SettingsPage | null {
  // Connection became Gateway: links and bookmarks to the old page land on it.
  if (tab === 'connection') return 'gateway'
  return settingsPages.some((page) => page.id === tab) ? (tab as SettingsPage) : null
}

export function SettingsView() {
  const route = useShellRoute()
  const isPhone = useIsPhone()
  const page = settingsPageOf(route.kind === 'settings' ? route.tab : null)
  const openEntry = useOpenEntry(page)
  if (isPhone) return page ? <PhonePage page={page} /> : <PhoneList openEntry={openEntry} />
  return <SettingsWindow page={page ?? 'general'} openEntry={openEntry} />
}

/** Opens what a search found, scrolled to its section once its page is there. */
function useOpenEntry(page: SettingsPage | null): (entry: SettingsEntry) => void {
  const navigate = useNavigate()
  const location = useLocation()
  const isPhone = useIsPhone()
  const { openActivity } = useShellNavigation()
  const [target, setTarget] = useState<SettingsEntry | null>(null)
  useLayoutEffect(() => {
    if (!target?.section || target.page !== page) return
    const heading = [...document.querySelectorAll<HTMLElement>('.settings-page h3')].find((item) => item.textContent === target.section)
    if (!heading) return
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({ block: 'start' })
  }, [target, page])
  return (entry) => {
    // Closing it comes back here.
    if (entry.page === 'activity') return openActivity()
    // A new object, so the same one chosen again scrolls again.
    setTarget({ ...entry })
    const state = location.state as ListState
    navigate({ pathname: settingsPath(entry.page), search: entry.search ?? '' }, isPhone ? { state: { ...state, fromList: true } } : { replace: true, state })
  }
}

function content(page: SettingsPage, isPhone: boolean): ReactNode {
  switch (page) {
    case 'general':
      return <GeneralSettings />
    case 'notifications':
      return <NotificationSettings />
    case 'voice':
      return <VoiceSettings />
    case 'gateway':
      return <ConnectionSettings showsGateways={!isPhone} />
    case 'bots':
      return <BotsSettings />
    case 'connections':
      return <ConnectionsSettings />
    case 'skills':
      return <SkillsSettings />
    case 'memory':
      return <MemorySettings />
    case 'usage':
      // Its own form: a Bot's numbers open inside it.
      return <UsageSettings />
    case 'plugins':
      return <PluginsSettings />
  }
}

/**
 * Opens a tab's page, going by the address as it is now. The router draws a new page a moment after
 * the address changes, and until then a tab that still looks open (Bots, just after its Plugins row)
 * would do nothing: Radix, and `openSettings`, take it for the page you're on.
 */
function useOpenTab(): (id: SettingsPage) => void {
  const navigate = useNavigate()
  const { state } = useLocation()
  return (id) => {
    const now = parseRoute(window.location.pathname)
    if (now.kind !== 'settings' || (settingsPageOf(now.tab) ?? 'general') === id) return
    navigate(settingsPath(id), { replace: true, state })
  }
}

/** Keep the tabs mounted for arrow-key navigation. Each page opens at the top of its own form. */
function SettingsWindow({ page, openEntry }: { page: SettingsPage; openEntry: (entry: SettingsEntry) => void }) {
  const [query, setQuery] = useState('')
  const openTab = useOpenTab()
  const { search } = useLocation()
  const worthDoing = useWorthDoingCount(useActiveGateway())
  return (
    <TabsPrimitive.Root orientation="vertical" value={page} onValueChange={(next) => openTab(next as SettingsPage)} className="settings-window flex h-full bg-pane text-ink">
      <div className="flex w-[216px] shrink-0 flex-col gap-2 overflow-y-auto p-3">
        <SearchField label="Search settings" value={query} onChange={setQuery} />
        {query.trim() !== '' && <SettingsResults query={query} isPhone={false} open={openEntry} />}
        {/* Hidden, not gone, while searching: its tab names the open page. */}
        <TabsPrimitive.List aria-label="Settings" className={cn('flex flex-col gap-0.5', query.trim() !== '' && 'hidden')}>
          {settingsPages.map(({ id, title, icon: Icon, group }, index) => (
            <Fragment key={id}>
              {group !== settingsPages[index - 1]?.group && (
                <span aria-hidden="true" className="px-3 pt-3 pb-1 text-[12px] text-secondary-ink first:pt-1">
                  {group}
                </span>
              )}
              <TabsPrimitive.Trigger
                value={id}
                // Radix says nothing for the tab it still shows as open; the others come through onValueChange.
                onMouseDown={(event) => id === page && event.button === 0 && !event.ctrlKey && openTab(id)}
                onFocus={() => id === page && openTab(id)}
                className="flex min-h-9 cursor-pointer items-center gap-3 rounded-sm px-3 text-sm font-medium outline-none hover:bg-bubble focus-visible:ring-2 focus-visible:ring-ring active:bg-selection pointer-coarse:min-h-11"
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
                {title}
                {id === 'gateway' && <WorthDoingMark count={worthDoing} className="ms-auto" />}
              </TabsPrimitive.Trigger>
            </Fragment>
          ))}
        </TabsPrimitive.List>
      </div>
      {settingsPages.map(({ id, title }) => (
        <TabsPrimitive.Content
          // Another Bot or part of it keeps the page, and the keyboard, where they are.
          key={id === page ? `open-${id}${keepsPlace.has(id) ? '' : search}` : id}
          value={id}
          className="settings-panel min-w-0 flex-1 overflow-y-auto overscroll-contain border-s border-border pb-8 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onScroll={({ currentTarget }) => currentTarget.toggleAttribute('data-scrolled', currentTarget.scrollTop >= 20)}
        >
          <h2 className="sticky top-0 z-[5] mt-5 mb-4 flex h-[52px] items-center bg-pane text-[22px] font-semibold">{title}</h2>
          <div className="settings-form settings-page">
            {id === page && (id === 'usage' ? <div className="-mx-4">{content(id, false)}</div> : content(id, false))}
          </div>
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  )
}

/** iPhone's Settings list. */
function PhoneList({ openEntry }: { openEntry: (entry: SettingsEntry) => void }) {
  const [query, setQuery] = useState('')
  const app = useApp()
  const gateway = useActiveGateway()
  const navigation = useShellNavigation()
  const changeGateway = useGatewayChange()
  const worthDoing = useWorthDoingCount(gateway)
  return (
    <div className="flex min-h-full flex-col bg-window">
      <PhoneHeader title="Settings" />
      <div className="flex flex-col gap-6 px-4 pt-3 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <SearchField label="Search settings" value={query} onChange={setQuery} />
        {query.trim() !== '' ? (
          <SettingsResults query={query} isPhone open={openEntry} />
        ) : (
          <>
            <PhoneGroup>
              {app.gateways.map((saved) => {
                const inUse = saved.id === gateway?.id
                const hasNews = app.gatewaysWithNews.has(saved.id)
                return (
                  <PhoneRow
                    key={saved.id}
                    onClick={() => (inUse ? navigation.openSettings('gateway') : changeGateway(() => (saved.signedIn ? app.switchTo(saved.id) : app.addGateway())))}
                    hint={inUse ? undefined : 'Switches to this gateway'}
                    leading={
                      <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-selection text-ink">
                        <Server aria-hidden="true" className="size-[18px]" />
                        <span aria-hidden="true" className={cn('absolute right-0 bottom-0 size-[11px] rounded-full border-2 border-window', inUse && gateway ? linkDotClass(gateway.linkState) : 'bg-secondary-ink')} />
                      </span>
                    }
                    trailing={inUse && worthDoing > 0 ? <WorthDoingMark count={worthDoing} /> : inUse ? (app.gateways.length > 1 ? <Check aria-label="In use" className="size-4 text-ink" /> : <ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />) : hasNews ? <NewsDot /> : null}
                  >
                    <span className="max-w-full truncate text-[17px] font-medium text-ink">{gatewayName(saved)}</span>
                    <span className="line-clamp-2 text-[14px] text-secondary-ink">
                      {inUse && gateway ? connectionStatus(gateway) : !saved.signedIn ? 'Signed out. Tap to sign in again.' : hasNews ? 'New notifications' : 'Tap to switch'}
                    </span>
                  </PhoneRow>
                )
              })}
              <PhoneRow
                onClick={() => changeGateway(() => app.addGateway())}
                disabled={!app.canAddGateway}
                leading={
                  <span className="grid size-11 shrink-0 place-items-center">
                    <Plus aria-hidden="true" className="size-[18px]" />
                  </span>
                }
              >
                <span className="text-ink">Add Gateway</span>
                {!app.canAddGateway && !app.isDemo && app.signedIn.length >= 2 && <span className="text-[14px] text-secondary-ink">Usual Bot connects to two gateways at most.</span>}
                {app.isDemo && <span className="text-[14px] text-secondary-ink">The demo’s gateways are made up.</span>}
              </PhoneRow>
              <PageRow page="bots" />
              <PageRow page="connections" />
              <PageRow page="skills" />
              <PageRow page="memory" />
              <PageRow page="plugins" />
              <PageRow page="usage" />
            </PhoneGroup>
            <PhoneGroup>
              <PageRow page="general" />
              <PageRow page="notifications" />
              <PageRow page="voice" />
            </PhoneGroup>
            <AboutSection />
          </>
        )}
      </div>
    </div>
  )
}

type ListState = { from?: string; fromList?: boolean } | null

/** A page pushed over the list, as iPhone's are: Back (the page's or the browser's) returns to it. */
function PageRow({ page }: { page: SettingsPage }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { title, icon: Icon } = settingsPages.find((item) => item.id === page)!
  return (
    <PhoneRow
      onClick={() => navigate(settingsPath(page), { state: { ...(location.state as ListState), fromList: true } })}
      leading={
        <span className="grid size-11 shrink-0 place-items-center text-ink">
          <Icon aria-hidden="true" className="size-[18px]" />
        </span>
      }
      trailing={<ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />}
    >
      <span className="text-ink">{title}</span>
    </PhoneRow>
  )
}

function PhoneGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">{children}</div>
}

function PhoneRow({ children, leading, trailing, onClick, disabled, hint }: { children: ReactNode; leading: ReactNode; trailing?: ReactNode; onClick: () => void; disabled?: boolean; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-description={hint}
      className="flex min-h-[52px] w-full cursor-pointer items-center gap-3.5 px-3 py-1.5 text-left text-[16px] outline-none hover:bg-selection focus-visible:bg-selection focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset disabled:cursor-default disabled:opacity-60"
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
      {trailing}
    </button>
  )
}

/** A page of iPhone's Settings: Back to the list, its title in the middle. */
function PhonePage({ page }: { page: SettingsPage }) {
  const navigation = useShellNavigation()
  const navigate = useNavigate()
  const location = useLocation()
  const { title } = settingsPages.find((item) => item.id === page)!
  // Opened from somewhere else (a link, the sidebar's puzzle piece): Back shows the list in its place.
  const back = () => ((location.state as ListState)?.fromList ? navigate(-1) : navigation.openSettings(null))
  return (
    <div className="flex min-h-full flex-col bg-window">
      <PhoneHeader
        title={title}
        back={
          <button
            type="button"
            onClick={back}
            className="flex h-11 cursor-pointer items-center gap-0.5 rounded-full pr-3 pl-1 text-[16px] text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            Settings
          </button>
        }
      />
      <div className={cn('settings-page settings-phone pb-[calc(2.5rem+env(safe-area-inset-bottom))]', page === 'usage' ? '' : 'px-4 pt-3')}>{content(page, true)}</div>
    </div>
  )
}

function PhoneHeader({ title, back }: { title: string; back?: ReactNode }) {
  return (
    // The overlay's close button sits at the top right, 44 px from the edge.
    <div className="sticky top-0 z-[5] grid h-[62px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-border bg-window px-2">
      <div className="justify-self-start">{back}</div>
      <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
      <div />
    </div>
  )
}
