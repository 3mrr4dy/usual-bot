/**
 * Settings › Bots › Model: what one Bot's new chats start on, whether it can reply now and what to do
 * when it can't, its plan's limits, and the backups Hermes may move to by itself.
 */
import { LoaderCircle, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { FieldNote, ProfileFailure, ProfileForm, ProfileNote, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { ModelPicker } from '@/features/settings/ModelPicker'
import { troubleWords } from '@/features/settings/modelWords'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { settingsPath, useShellNavigation } from '@/features/shell/navigation'
import { PlanLimitRow } from '@/features/usage/PlanLimits'
import { modelName } from '@/model/chat/modelName'
import { useModel } from '@/model/observable'
import type { BotModel, ModelRoute } from '@/model/profile/BotModel'

export function BotModelSettings({ bot: shared, agentName, online }: { bot: BotModel; agentName: string; online: boolean }) {
  const bot = useModel(shared)
  const navigation = useShellNavigation()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [picking, setPicking] = useState<'default' | 'backup' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [dearer, setDearer] = useState<{ route: ModelRoute; message: string } | null>(null)
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    if (online) void bot.refresh()
  }, [bot, online])

  if (bot.phase !== 'ready') {
    return (
      <ProfileForm>
        <ProfileSection title="Model">
          {!online ? <ProfileNote>The model loads when the gateway is back online.</ProfileNote> : bot.phase === 'failed' ? <ProfileFailure message={bot.failure ?? ''} retry={() => bot.refresh()} /> : <SettingsSkeleton label="Loading the model" rows={4} />}
        </ProfileSection>
      </ProfileForm>
    )
  }
  const { current, backups } = bot
  const trouble = bot.trouble()
  const off = !online || bot.isBusy
  const limits = (current && bot.provider(current.provider)?.limits) ?? []
  const open = (use: 'default' | 'backup') => {
    setProblem(null)
    setPicking(use)
  }
  const choose = async (route: ModelRoute, confirmed = false) => {
    setProblem(null)
    const result = await bot.choose(route, confirmed)
    if (result.kind === 'needsConfirmation') setDearer({ route, message: result.message })
    else if (result.kind === 'failed') setProblem(result.message)
    else setPicking(null)
  }
  const addBackup = async (route: ModelRoute) => {
    if (await bot.addBackup(route)) setPicking(null)
    else setProblem(bot.problem)
  }
  const check = async () => {
    setChecking(true)
    await bot.refresh()
    setChecking(false)
  }
  return (
    <ProfileForm>
      {(trouble || !current) && (
        <section aria-label="Can’t reply now" className="flex flex-col gap-3 rounded-xl bg-needs-you-fill px-3.5 py-3 text-[14px] text-needs-you-ink">
          <div className="flex items-start gap-2.5">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-[17px] shrink-0" />
            <div role="status" className="flex min-w-0 flex-col gap-1 leading-snug [overflow-wrap:anywhere]">
              <p className="font-medium">{current ? `${agentName} can’t reply on ${modelName(current.model)} now` : `${agentName} has no model`}</p>
              {trouble && <p className="text-[13px]">{troubleWords(trouble)}</p>}
              {backups && !(bot.backupsAreOld && backups.length === 0) && <p className="text-[13px]">{backups.length > 0 ? 'Hermes tries its backups, below, in order.' : 'It has no backup, so Hermes won’t send its chats anywhere else.'}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={off} onClick={() => open('default')}>
              Choose Another Model…
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={off || checking} onClick={() => void check()}>
              {checking && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              Check Again
            </Button>
            {trouble?.kind !== 'limited' && (
              <Button type="button" size="sm" variant="secondary" onClick={() => navigate({ pathname: settingsPath('gateway'), search: '?page=models' }, { replace: true, state })}>
                Sign-Ins and Keys
              </Button>
            )}
          </div>
        </section>
      )}
      {current && (
        <ProfileSection title="New chats start on" footer="A chat already open keeps its model. Change that one from its own model menu.">
          <ProfileRow>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="[overflow-wrap:anywhere]">{modelName(current.model)}</span>
              <span className="text-[12.5px] text-secondary-ink">{bot.providerName(current.provider)}</span>
            </span>
            <Button type="button" variant="outline" size="sm" disabled={off} onClick={() => open('default')}>
              Change…
            </Button>
          </ProfileRow>
        </ProfileSection>
      )}
      {bot.notice && (
        <p role="status" className="px-3.5 text-[13px] text-secondary-ink">
          {bot.notice}
        </p>
      )}
      {bot.failure && <FieldNote>This may be old: {bot.failure}</FieldNote>}
      {current && limits.length > 0 && (
        <ProfileSection
          title={`${bot.providerName(current.provider)} limits`}
          footer={
            <button type="button" onClick={() => navigation.openSettings('usage')} className="cursor-pointer rounded-sm underline underline-offset-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
              Usage of every Bot
            </button>
          }
        >
          {limits.map((limit) => (
            <PlanLimitRow key={limit.label} limit={limit} />
          ))}
        </ProfileSection>
      )}
      <ProfileSection
        title="Backups"
        footer={backups?.length ? 'When its model can’t reply, Hermes moves to these in order without asking, and that provider gets the chat.' : backups && !bot.backupsAreOld && 'Without one, a chat waits until its model works again or you choose another.'}
      >
        {backups === null ? (
          <ProfileNote>This gateway didn’t say which backups the Bot has, so Hermes may still use one.</ProfileNote>
        ) : (
          <>
            {backups.length === 0 && !bot.backupsAreOld && <ProfileNote>None</ProfileNote>}
            {backups.map((route, index) => (
              <ProfileRow key={`${route.provider} ${route.model} ${index}`}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="[overflow-wrap:anywhere]">{modelName(route.model)}</span>
                  <span className="text-[12.5px] text-secondary-ink">{bot.providerName(route.provider)}</span>
                </span>
                {!bot.backupsAreOld && (
                  <Button type="button" variant="ghost" size="sm" disabled={off} aria-label={`Remove ${modelName(route.model)}`} onClick={() => void bot.removeBackup(route)}>
                    Remove
                  </Button>
                )}
              </ProfileRow>
            ))}
            {bot.backupsAreOld ? (
              <ProfileNote>This Bot has backups saved an older way. Hermes still uses them. Change them in its config.yaml.</ProfileNote>
            ) : (
              <div className="px-2 py-1">
                <Button type="button" variant="ghost" size="sm" disabled={off} onClick={() => open('backup')}>
                  Add Backup…
                </Button>
              </div>
            )}
          </>
        )}
      </ProfileSection>
      {bot.problem && picking === null && <FieldNote tone="danger">{bot.problem}</FieldNote>}
      {picking && <ModelPicker bot={bot} agentName={agentName} use={picking} problem={problem} close={() => setPicking(null)} perform={(route) => void (picking === 'backup' ? addBackup(route) : choose(route))} />}
      {dearer && (
        <Confirm
          open
          onOpenChange={(isOpen) => !isOpen && setDearer(null)}
          title={`Use ${modelName(dearer.route.model)}?`}
          message={dearer.message}
          verb="Use It"
          onConfirm={() => void choose(dearer.route, true)}
        />
      )}
    </ProfileForm>
  )
}
