/**
 * Port of UsualUI/Settings/PlanLimitSections.swift and Thread/PlanLimitNotice.swift.
 *
 * Settings › Usage: how much of each subscription's limits is used, one section per login, when
 * the gateway reports any. Nothing shows for API keys, which have no such limits.
 *
 * Above the message box: a notice when the subscription a chat or room runs on is near a limit (90%
 * and up), or past it. The ✕ hides a warning until the next band (95%) or the limit resets; a
 * used-up limit stays, since replies won't come until then. The message box stays usable: Hermes's
 * numbers can be minutes old, and a fallback model may still answer.
 */
import { OctagonX, TriangleAlert, X } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'
import { chipTarget, StatusChip } from '@/features/composer/ComposerBars'
import { local } from '@/lib/storage'
import { cn } from '@/lib/utils'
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

function PlanLimitRow({ limit, now = Date.now() }: { limit: PlanLimit; now?: number }) {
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

/** Whether `warning`'s strip shows: there is one, and ✕ hasn't hidden it. */
export function usePlanLimitShown(warning: PlanLimitWarning | null): boolean {
  const keys = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => local.get(dismissedKey) ?? ''
  )
  if (!warning) return false
  return isUsedUp(warning.limit) || !String(keys).split('\n').includes(warning.dismissKey)
}

/**
 * The notice itself, for a chat (`chatWarningText`) or a room (`roomWarningText`): a chip with the
 * provider and how much is used while near the limit, and the whole sentence once it's used up.
 */
export function PlanLimitNotice({ warning, text }: { warning: PlanLimitWarning; text: string }) {
  const shown = usePlanLimitShown(warning)
  if (!shown) return null
  if (isUsedUp(warning.limit)) {
    return (
      <div role="status" data-notice-full="" className="flex items-start gap-2 rounded-[18px] border border-border bg-floating py-2 pr-3.5 pl-3.5 shadow-float">
        <OctagonX className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden="true" />
        <p className="flex-1 text-[12.5px] text-ink">{text}</p>
      </div>
    )
  }
  return (
    <StatusChip
      icon={TriangleAlert}
      tint="text-needs-you-ink"
      label={
        <>
          <span className="truncate">{warning.provider}</span>
          {/* Rounded as the sentence rounds it. */}
          <span className="shrink-0 text-secondary-ink tabular-nums">{Math.min(99, Math.floor(warning.limit.usedPercent))}% used</span>
        </>
      }
      detail={text}
    >
      <button
        type="button"
        aria-label="Hide this warning"
        className={cn('grid size-[26px] shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink transition-colors hover:bg-selection hover:text-ink motion-reduce:transition-none', chipTarget)}
        onClick={() => dismiss(warning.dismissKey)}
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </StatusChip>
  )
}

/**
 * A room's strip: the fullest limit any member is near, naming the members it stops. Put it just
 * above the room's message box. Reads the members' limits when the room opens.
 */
export function RoomPlanLimitNotice({ gateway, members }: { gateway: GatewayModel; members: Contact[] }) {
  const limits = useModel(profileFeatures(gateway).planLimits)
  const online = gateway.linkState.kind === 'online'
  const memberKey = members.map((member) => member.id).join('|')
  useEffect(() => {
    if (online) void limits.refresh(members)
    // Again when the members change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limits, online, memberKey])
  const found = limits.warning(members)
  if (!found) return null
  return <PlanLimitNotice warning={found.warning} text={roomWarningText(found.warning, found.members.map((member) => member.name))} />
}
