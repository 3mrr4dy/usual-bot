/**
 * Port of UsualUI/Settings/NotificationSettings.swift and PushSection.swift: what alerts you, this
 * browser with the gateway's plugin (Web Push), and the Bots and rooms it hears from.
 *
 * Browsers differ from the Mac in where they can be reached: only over https or on localhost, on
 * iPhone and iPad only from the Home Screen, and only with a plugin new enough to send Web Push.
 * Each case says so, and what to do.
 */
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { ChatAlertsSettings } from '@/features/notifications/ChatAlertsControls'
import { useShellNavigation } from '@/features/shell/navigation'
import { SettingsActions, SettingsNote, SettingsSection, SettingsToggle, SettingsValue } from '@/features/settings/parts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { notificationCenter } from '@/model/notifications/center'
import type { NotificationChoices } from '@/model/notifications/choices'
import type { PushDevice } from '@/model/notifications/PushDevice'
import { webPushSince } from '@/model/notifications/PushDevice'
import { ChoicesWaiting, TestResult, Troubleshooting } from '@/features/notifications/PushHelp'
import { offlineWords, unblockWords } from '@/features/notifications/pushWords'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

export function NotificationSettings() {
  const app = useApp()
  const gateway = useActiveGateway()
  const center = useModel(notificationCenter(app))
  const choices = useModel(center.choices)
  const device = useModel(center.device)
  // This browser's own section says it when that's what stands in the way.
  const blocked = device?.permission === 'denied' && device.status !== 'blocked'

  return (
    <div className="flex flex-col gap-6">
      {blocked && (
        <SettingsSection title="Notifications are off">
          <SettingsNote tone="ink" role="alert">
            Notifications are blocked for this site, so the alerts below appear only inside this page. {unblockWords()}
          </SettingsNote>
        </SettingsSection>
      )}
      <AlertsSection choices={choices} />
      {gateway && device && <PushSection gateway={gateway} device={device} choices={choices} />}
      {gateway && <ChatAlertsSettings gateway={gateway} />}
      <SettingsSection title="Browser permission">
        <SettingsValue label="Notifications">{permissionLabel(device)}</SettingsValue>
      </SettingsSection>
      <p className="px-1 text-[12px] leading-snug text-secondary-ink">Your browser’s and your system’s notification settings, and Focus, can also silence alerts.</p>
    </div>
  )
}

function permissionLabel(device: PushDevice | null): string {
  if (!device || device.permission === 'unsupported') return 'Not available here'
  if (device.permission === 'granted') return 'Allowed'
  if (device.permission === 'denied') return 'Blocked in this browser'
  return 'Not asked yet'
}

function AlertsSection({ choices }: { choices: NotificationChoices }) {
  const any = choices.anyEnabled
  return (
    <SettingsSection
      title="Alerts"
      footer="Alerts appear unless you’re reading that chat. While Usual Bot is in front, they show inside the page. Hiding previews keeps what Bots say and ask for out of new notifications."
    >
      <SettingsToggle label="Messages and replies" checked={choices.get('messages')} onChange={(on) => choices.set('messages', on)} />
      <SettingsToggle label="When a Bot needs you" checked={choices.get('needsYou')} onChange={(on) => choices.set('needsYou', on)} />
      <SettingsToggle label="Background task completions" checked={choices.get('tasks')} onChange={(on) => choices.set('tasks', on)} note="Only while Usual Bot is open in a tab." />
      <SettingsToggle label="Play a sound" checked={choices.get('sound')} onChange={(on) => choices.set('sound', on)} disabled={!any} />
      <SettingsToggle label="Show previews" checked={choices.get('previews')} onChange={(on) => choices.set('previews', on)} disabled={!any} />
    </SettingsSection>
  )
}

/** This browser with the gateway's plugin: whether it can be reached, and what's left to do if not. */
function PushSection({ gateway, device, choices }: { gateway: GatewayModel; device: PushDevice; choices: NotificationChoices }) {
  const navigation = useShellNavigation()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await action()
    } catch (error) {
      setProblem(describeError(error))
    } finally {
      setBusy(false)
    }
  }
  // The gateway in use is read again as its link comes and goes (`useActiveGateway`).
  const offline = !gateway.isDemo && !gateway.onlineLink
  const pluginButton = (label: string) => (
    <SettingsActions>
      <Button type="button" size="sm" onClick={() => navigation.openSettings('plugins')}>
        {label}
      </Button>
    </SettingsActions>
  )

  let body: ReactNode
  switch (device.status) {
    case 'checking':
      body = offline ? <SettingsNote tone="ink">{offlineWords(false)}</SettingsNote> : <Checking text="Checking your gateway…" />
      break
    case 'noPlugin':
      body = (
        <>
          <SettingsNote tone="ink">Your gateway doesn’t have the Usual Bot plugin yet. It’s what sends notifications to this browser while Usual Bot is closed.</SettingsNote>
          {pluginButton('Install the Plugin…')}
        </>
      )
      break
    case 'oldPlugin':
      body = (
        <>
          <SettingsNote tone="ink">{`Your gateway’s Usual Bot plugin is older than ${webPushSince}, the first to send notifications to browsers. Update it to get them here while Usual Bot is closed.`}</SettingsNote>
          {pluginButton('Update the Plugin…')}
        </>
      )
      break
    case 'failed':
      body = (
        <>
          <SettingsNote tone="danger" role="alert">
            {device.problem ?? 'Couldn’t read your gateway’s plugin.'}
          </SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" disabled={!gateway.http} onClick={() => gateway.http && void gateway.plugin.refresh(gateway.http)}>
              Try Again
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'off':
      body = (
        <>
          <SettingsNote>Notifications from this gateway are off in this browser. Turn them on in its Connection settings.</SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" onClick={() => navigation.openSettings('gateway')}>
              Connection Settings
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'unavailable':
      body = <SettingsNote tone="ink">{unavailableWords(device)}</SettingsNote>
      break
    case 'askPermission':
      body = (
        <>
          <SettingsNote tone="ink">Get notifications in this browser even when Usual Bot isn’t open. Your browser asks you to allow them first.</SettingsNote>
          <SettingsActions>
            <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => device.enable())}>
              Turn On Notifications
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'blocked':
      body = <SettingsNote tone="ink">Notifications are blocked for this site. {unblockWords()} Then come back to this page.</SettingsNote>
      break
    case 'adding':
      body = offline ? <SettingsNote tone="ink">{offlineWords(false)}</SettingsNote> : <Checking text="Adding this browser to your gateway…" />
      break
    case 'notAdded':
      body = (
        <>
          <SettingsNote tone="danger" role="alert">
            {device.problem ?? 'Couldn’t add this browser to your gateway.'}
          </SettingsNote>
          <SettingsActions>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run(() => device.refresh())}>
              Try Again
            </Button>
          </SettingsActions>
        </>
      )
      break
    case 'connected':
      body = (
        <>
          <SettingsValue label="Status">{device.pushesNow(false) ? 'Gets notifications, open or closed' : 'Only while you use it'}</SettingsValue>
          {offline && <SettingsNote tone="ink">{offlineWords(true)}</SettingsNote>}
          {device.choicesWait && <ChoicesWaiting offline={offline} busy={busy} onRetry={() => void run(() => device.saveChoices())} />}
          <SettingsToggle
            label="Always notify this browser"
            checked={choices.get('always')}
            onChange={(on) => choices.set('always', on)}
            note="Off, this browser is notified while you use it, or when no Mac or iPhone is signed up to this gateway, so you don’t hear everything twice. On, it’s notified like your other devices, even with no Usual Bot tab open."
          />
          <div>
            <SettingsActions>
              <Button type="button" variant="outline" size="sm" disabled={busy || offline || device.isDemo} onClick={() => void run(() => device.sendTest())}>
                {device.test === 'sending' ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
                Send Test
              </Button>
            </SettingsActions>
            {device.isDemo ? <SettingsNote>The demo has no gateway to send a test from.</SettingsNote> : <TestResult progress={device.test} />}
          </div>
        </>
      )
      break
  }

  return (
    <SettingsSection
      title="This browser"
      footer="Reach this browser even when Usual Bot isn’t open. Your gateway encrypts each notification for this browser alone and sends it through the browser’s own push service, which can’t read it."
    >
      {body}
      {problem && (
        <SettingsNote tone="danger" role="alert">
          {problem}
        </SettingsNote>
      )}
      {device.status === 'connected' && <Troubleshooting routesSessions={device.routesSessions} />}
    </SettingsSection>
  )
}

/** Why this browser can't take Web Push here, and what to do. */
export function unavailableWords(device: Pick<PushDevice, 'support'>): string {
  if (device.support === 'insecure') {
    return 'Browsers send notifications only to pages opened over https, or on this computer as localhost. This page is on plain http, so Usual Bot alerts you only while its tab is open. The tailnet setup in the web guide gives you https.'
  }
  if (device.support === 'homeScreen') {
    return 'On iPhone and iPad, Safari sends notifications only to Usual Bot on your Home Screen. Tap Share, then Add to Home Screen, and open Usual Bot from there.'
  }
  return 'This browser can’t get notifications while Usual Bot is closed. Usual Bot alerts you while its tab is open.'
}

function Checking({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-secondary-ink">
      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
      {text}
    </p>
  )
}


