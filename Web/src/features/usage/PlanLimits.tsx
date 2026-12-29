/**
 * Port of UsualUI/Settings/PlanLimitSections.swift and Thread/PlanLimitNotice.swift.
 *
 * Settings › Usage: how much of each subscription's limits is used, one section per login, when
 * the gateway reports any. Nothing shows for API keys, which have no such limits.
 *
 * Above the message box: a chip when the subscription a chat or room runs on is nearly out (95%
 * and up) or past its limit, and from 90% in the chat that was open as it got there. Hide puts a
 * warning away until the next band or the limit resets; a
 * used-up limit stays, since replies won't come until then. The message box stays usable: Hermes's
 * numbers can be minutes old, and a fallback model may still answer.
 */
import { OctagonX, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { NoticePanel } from '@/features/composer/ActivityPanel'
import { local } from '@/lib/storage'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { isUsedUp, type PlanLimit, type PlanLimitWarning, roomWarningText } from '@/model/usage/planLimit'
import type { PlanLimitOverview } from '@/model/usage/PlanLimitOverview'
import { ProfileSection } from '@/features/profile/ProfileParts'

const list = new Intl.ListFormat(undefined, { type: 'conjunction' })

export function PlanLimitSections({ limits: shared }: { limits: PlanLimitOverview }) {
  const limits = useModel(shared)
  return (
    <>
      {limits.accounts.map((account) => (
        <ProfileSection
          key={account.id}
          title={`${account.provider.name} subscription`}
          footer={`Used by ${list.format(account.bots.map((bot) => bot.name))}. The numbers come from ${account.provider.name} through your gateway, and can be a few minutes old.`}
        >
          {account.provider.limits.map((limit) => (
            <PlanLimitRow key={limit.label} limit={limit} />
          ))}
        </ProfileSection>
      ))}
    </>
  )
}

export function PlanLimitRow({ limit, now = Date.now() }: { limit: PlanLimit; now?: number }) {
  const used = `${Math.round(limit.usedPercent)}% used`
  const reset =
    limit.resetsAt !== undefined && limit.resetsAt > now ? ` · resets ${new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' }).format(...resetIn(limit.resetsAt - now))}` : ''
  const tint = isUsedUp(limit) ? 'bg-danger' : limit.usedPercent >= 90 ? 'bg-needs-you-ink' : 'bg-primary'
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-2.5">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 text-[14px] text-ink">{limit.label}</span>
        <span className="text-[12px] text-secondary-ink">{used + reset}</span>
      </div>
      <span
        className="relative block h-1.5 overflow-hidden rounded-full bg-border"
        role="meter"
        aria-label={limit.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(limit.usedPercent, 100))}
        aria-valuetext={used + reset}
      >
        <span className={`absolute inset-y-0 left-0 rounded-full ${tint}`} style={{ width: `${Math.min(limit.usedPercent, 100)}%` }} />
      </span>
    </div>
  )
}

function resetIn(ms: number): [number, Intl.RelativeTimeFormatUnit] {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return [minutes, 'minute']
  const hours = Math.round(minutes / 60)
  if (hours < 48) return [hours, 'hour']
  return [Math.round(hours / 24), 'day']
}

// MARK: - The notice above the message box

const dismissedKey = 'dismissedPlanLimits'
const listeners = new Set<() => void>()

function dismissed(): string[] {
  const value = local.get(dismissedKey)
  return typeof value === 'string' ? value.split('\n').filter(Boolean) : []
}

/** The newest keys only: a key stops mattering once its limit resets. */
export function addingDismissed(key: string, keys: string[]): string[] {
  return [...keys.slice(-19), key]
}

function dismiss(key: string) {
  local.set(dismissedKey, addingDismissed(key, dismissed()).join('\n'))
  for (const listener of listeners) listener()
}

/** From here a limit is close enough to say in every chat on it. */
const urgentPercent = 95
/** Warnings that came while their chat was open (`chat|dismissKey`). */
const crossed = new Set<string>()

/**
 * Whether this chat went past 90% while it was open: `known` once its limits have been read. One
 * that was already there when you came says nothing until it's urgent; Settings › Usage has it.
 */
export function usePlanLimitCrossed(chatId: string, known: boolean, warning: PlanLimitWarning | null): boolean {
  const wasClear = useRef(false)
  const key = warning ? `${chatId}|${warning.dismissKey}` : null
  if (key === null) wasClear.current ||= known
  else if (wasClear.current) crossed.add(key)
  return key !== null && crossed.has(key)
}

/** Whether `warning` shows: it's urgent or `isNew` (`usePlanLimitCrossed`), and Hide hasn't put it away. */
export function usePlanLimitShown(warning: PlanLimitWarning | null, isNew = false): boolean {
  const keys = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => local.get(dismissedKey) ?? ''
  )
  if (!warning || (warning.limit.usedPercent < urgentPercent && !isNew)) return false
  return isUsedUp(warning.limit) || !String(keys).split('\n').includes(warning.dismissKey)
}

/** The chip's panel, for a chat (`chatWarningText`) or a room (`roomWarningText`): the whole sentence, and Hide while the limit isn't used up. */
export function PlanLimitNotice({ warning, text }: { warning: PlanLimitWarning; text: string }) {
  const usedUp = isUsedUp(warning.limit)
  return (
    <NoticePanel
      icon={usedUp ? OctagonX : TriangleAlert}
      tone={usedUp ? 'bad' : 'attention'}
      title={usedUp ? 'Plan limit used up' : 'Near a plan limit'}
      note={warning.provider}
      action={usedUp ? undefined : { label: 'Hide', spoken: 'Hide this warning', run: () => dismiss(warning.dismissKey) }}
    >
      {text}
    </NoticePanel>
  )
}

/** A room's: the fullest limit any member is near, naming the members it stops. Reads the members' limits when the room opens. */
export function useRoomPlanLimit(gateway: GatewayModel, members: Contact[]): { warning: PlanLimitWarning; text: string } | null {
  const limits = useModel(profileFeatures(gateway).planLimits)
  const online = gateway.linkState.kind === 'online'
  const memberKey = members.map((member) => member.id).join('|')
  useEffect(() => {
    if (online) void limits.refresh(members)
    // Again when the members change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limits, online, memberKey])
  const found = limits.warning(members)
  const shown = usePlanLimitShown(found?.warning ?? null)
  if (!found || !shown) return null
  return { warning: found.warning, text: roomWarningText(found.warning, found.members.map((member) => member.name)) }
}
