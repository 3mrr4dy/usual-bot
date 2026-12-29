/**
 * What an address in Settings says beyond its page: the Bot (`?bot=`, on Bots, Apps,
 * Skills and Plugins), the part of it Bots shows (`?section=`), Apps' view (`?view=`), and what a search
 * chose there: the app to open (`?app=`) or the account to look up (`?find=`). Replaced
 * rather than pushed: Settings' close goes back to where it opened from.
 */
import { useLocation, useNavigate } from 'react-router'
import type { SettingsPage } from '@/features/settings/settingsPages'
import { settingsPath } from '@/features/shell/navigation'
import { parseRoute } from '@/features/shell/routes'
import { sessionContact } from '@/model/chat/workspace'
import { type Contact, isMainBot, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway } from '@/model/react'

export type BotSection = 'overview' | 'model' | 'apps' | 'approvals'

/** The pages that change their own address as you use them, so a change mustn't reopen them. */
export const keepsPlace: ReadonlySet<SettingsPage> = new Set<SettingsPage>(['bots', 'connections', 'skills', 'memory', 'plugins'])

export function botsOf(gateway: GatewayModel): Contact[] {
  return gateway.contacts.filter((contact) => contact.kind === 'agent').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

/** The Bot last picked, so Bots, Apps and Plugins stay on it from one to the next. */
const lastPicked = new WeakMap<GatewayModel, { id: string; origin: string }>()

export function useSettingsQuery() {
  const location = useLocation()
  const navigate = useNavigate()
  const gateway = useActiveGateway()
  const origin: string = typeof location.state?.from === 'string' ? location.state.from : ''
  const from = parseRoute(origin.split('?')[0])
  const current = from.kind === 'chat' ? from.contactId : from.kind === 'workspace' && from.session ? sessionContact(from.session) : null
  const contact = current && gateway ? gateway.contact(current) : null
  const previous = gateway ? lastPicked.get(gateway) : undefined
  const search = new URLSearchParams(location.search)
  const chosen = search.get('bot') ?? (previous?.origin === origin ? previous.id : undefined)
  const remember = (id: string) => { if (gateway) lastPicked.set(gateway, { id, origin }) }
  const named = search.get('section')
  return {
    section: (named === 'apps' || search.get('app') ? 'apps' : named === 'model' || named === 'approvals' ? named : 'overview') as BotSection,
    /** One Bot's apps, or every Bot's. An older link's `accounts` is the first. */
    view: search.get('view') === 'bots' ? ('bots' as const) : ('apps' as const),
    app: search.get('app'),
    find: search.get('find'),
    /** The Bot the address names, the last one picked, or the main one. */
    pick: (bots: Contact[]): Contact | undefined => bots.find((bot) => bot.id === chosen)
      ?? (contact ? bots.find(bot => profileOf(bot) === profileOf(contact)) : undefined)
      ?? bots.find(isMainBot) ?? bots[0],
    /** Changes this page's address, keeping the rest of it. */
    change: (values: { bot?: string; section?: BotSection; view?: 'bots' | 'apps'; find?: string }) => {
      if (values.bot) remember(values.bot)
      const next = new URLSearchParams(location.search)
      // What a search chose is spent once you move on.
      next.delete('app')
      next.delete('find')
      for (const [key, value] of Object.entries(values)) next.set(key, value)
      navigate({ pathname: location.pathname, search: `?${next}` }, { replace: true, state: location.state })
    },
    /** Another page, about the same Bot. */
    openPage: (page: SettingsPage, bot: string) => {
      remember(bot)
      navigate({ pathname: settingsPath(page), search: `?${new URLSearchParams({ bot })}` }, { replace: true, state: location.state })
    },
    openBot: (bot: string, section: BotSection, app?: string) => {
      remember(bot)
      navigate({ pathname: settingsPath('bots'), search: `?${new URLSearchParams({ bot, section, ...(app ? { app } : {}) })}` }, { replace: true, state: location.state })
    }
  }
}
