/**
 * Port of UsualUI/Profile/RestoreBotForm.swift and NewBotSheet.swift's Restore section: a backup
 * becomes a new Bot, under a name no Bot has. Nothing that's there changes, so one sentence says so
 * in place of a separate confirmation.
 */
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { botBackups, restoreBot } from '@/model/bots/backups'
import { backupFileTypes, largestBackup, restoreNameProblem, suggestedBackupName } from '@/model/bots/botBackups'
import { longestBotName, type NewBot } from '@/model/bots/editing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { BotFormActions, BotNameField, quietLink } from '@/features/profile/BotForm'
import { newBotNote } from '@/features/profile/NewBot'

/** New Bot's way to Restore, where the gateway can. `pick` gets the chosen file, `problem` what's wrong with it. */
export function RestoreEntry({ gateway, pick, problem, disabled = false }: { gateway: GatewayModel; pick: (file: File) => void; problem: (words: string | null) => void; disabled?: boolean }) {
  const backups = useModel(botBackups(gateway))
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void backups.check()
  }, [backups, online])
  if (!backups.support.canRestore) return null
  const choose = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = backupFileTypes
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      if (file.size > largestBackup) return problem('That backup is over 100 MB, more than Hermes takes at once.')
      problem(null)
      pick(file)
    })
    input.click()
  }
  return (
    <Button
      type="button"
      variant="link"
      className={quietLink}
      aria-description="Makes a new Bot from a file saved with Back Up"
      onClick={choose}
      disabled={disabled}
    >
      Restore from a Backup…
    </Button>
  )
}

export function restoredNote(name: string) {
  return `${name} is restored. Backups leave out keys, so add any it needs in Hermes.`
}

/** `back` returns to New Bot; `onDone` gets the new Bot's contact ID to open it, or nothing when cancelled. */
export function RestoreBotForm({
  gateway,
  backup,
  back,
  onDone
}: {
  gateway: GatewayModel
  backup: File
  back: () => void
  onDone: (contactId?: string) => void
}) {
  const [name, setName] = useState(() => suggestedBackupName(backup.name, gateway.takenBotNames))
  const [restoring, setRestoring] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const id = useId()
  const unavailable = gateway.botEditingUnavailable
  // Once Restore is pressed the Bot being made is listed, so its own name would read as taken.
  const nameProblem = !restoring && !made ? restoreNameProblem(name, gateway.takenBotNames) : null
  const canRestore = !restoring && !made && nameProblem === null && unavailable === null && name.trim().length <= longestBotName
  const restore = async () => {
    if (!canRestore) return
    setRestoring(true)
    setProblem(null)
    try {
      const bot = await restoreBot(gateway, backup, name)
      const title = name.trim()
      // Always a word before its chat opens: a backup holds no keys.
      setMade({ bot, note: newBotNote(bot, title) ?? restoredNote(title) })
    } catch (error) {
      setProblem(`The Bot wasn’t restored. ${describeError(error)}`)
    }
    setRestoring(false)
  }
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (made) onDone(made.bot.id)
        else void restore()
      }}
    >
      <fieldset disabled={restoring || made !== null} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <BotNameField id={id} name={name} problem={nameProblem} onName={setName} autoFocus />
        <p className="px-1 text-[12.5px] leading-snug text-secondary-ink [overflow-wrap:anywhere]">“{backup.name}” becomes a new Bot. No Bot that’s here changes.</p>
      </fieldset>
      {made && (
        <p className="px-1 text-[13.5px] whitespace-pre-wrap text-ink" role="status">
          {made.note}
        </p>
      )}
      {problem && (
        <p className="px-1 text-[13px] text-danger" role="alert">
          {problem}
        </p>
      )}
      {unavailable && !made && <p className="px-1 text-[13px] text-secondary-ink">{unavailable}</p>}
      <BotFormActions
        cancel={made ? null : { title: 'Back', perform: back }}
        action={made ? 'Open Chat' : 'Restore'}
        busy={restoring ? 'Restoring…' : null}
        enabled={made !== null || canRestore}
      />
    </form>
  )
}
