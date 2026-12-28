/**
 * Port of UsualUI/Profile/NewBotSheet.swift: makes a Bot. A name, a face and what it's for if you
 * like. Its model, skills and tools start from Hermes's defaults.
 *
 * What you've filled in is kept when the dialog is closed with ✕ or Esc, so opening it again carries
 * on; Cancel and Create start it afresh.
 */
import { useId, useRef, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { preparePicture } from '@/model/bots/botPictureFile'
import type { BotLook } from '@/model/roster/botMetaWrite'
import { createBot, longestBotName, type NewBot } from '@/model/bots/editing'
import { useActiveGateway } from '@/model/react'
import { botName, botNameProblem } from '@/model/roster/botName'
import { BotField, botFieldClass, BotFormActions, BotNameField, quietLink } from '@/features/profile/BotForm'
import { usePictureDrop } from '@/features/profile/BotEditing'
import { anyLook, LookPicker } from '@/features/profile/LookPicker'
import { RestoreBotForm, RestoreEntry } from '@/features/profile/RestoreBot'
import { useShell } from '@/features/shell/ShellContext'

/** What to say before the new Bot opens, if anything. */
export function newBotNote(bot: NewBot, name: string): string | null {
  const notes: string[] = []
  if (!bot.canReply) notes.push(`${name} is ready, but it can’t reply yet: Hermes found no model it can use. Choose one for it in the Hermes app.`)
  if (bot.pictureFailed) notes.push(`${name} is ready, but its picture didn’t save. Try again from its profile.`)
  return notes.length ? notes.join('\n\n') : null
}

interface Draft {
  name: string
  about: string
  /** The picture as it will look: the middle square. */
  picture: string | null
  look: Required<BotLook>
}

const blank = (): Draft => ({ name: '', about: '', picture: null, look: anyLook() })
let kept: Draft | null = null

/** What's filled in, kept in this page until it's cancelled or made. */
function useNewBotDraft() {
  const [draft, setDraft] = useState(() => kept ?? blank())
  const edit = (change: Partial<Draft>) =>
    setDraft((current) => {
      kept = { ...current, ...change }
      return kept
    })
  return { draft, edit, forget: () => (kept = null) }
}

/**
 * `onDone` gets the new Bot's contact ID to open it, or nothing when cancelled. `onRestoring` is
 * told when a backup picked to restore shows Restore in place of New Bot.
 */
function NewBotForm({ onDone, onRoom, onRestoring, onBusy }: { onRoom: () => void; onDone: (contactId?: string) => void; onRestoring: (restoring: boolean) => void; onBusy: (busy: boolean) => void }) {
  const gateway = useActiveGateway()
  const { draft, edit, forget } = useNewBotDraft()
  const { name, about, picture, look } = draft
  const [creating, setCreating] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Made, with something to say before it opens. */
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const [backup, setBackup] = useState<File | null>(null)
  const ids = { name: useId(), about: useId() }
  const typed = botName(name)
  const unavailable = gateway ? gateway.botEditingUnavailable : 'You’re not connected to a gateway.'
  // Once Create is pressed the Bot being made is listed, so its own name would read as taken.
  const nameProblem = gateway && !creating && !made ? (name.trim().length > longestBotName ? `Use ${longestBotName} characters or fewer.` : botNameProblem(typed, gateway.takenBotNames)) : null
  const canCreate = !creating && !made && nameProblem === null && unavailable === null && gateway !== null
  const use = async (file: Blob) => {
    const square = await preparePicture(file)
    if (!square) return setProblem('That file isn’t a picture Usual Bot can read.')
    setProblem(null)
    edit({ picture: square })
  }
  const drop = usePictureDrop(!creating && !made, (file) => void use(file))
  const restoring = (file: File | null) => {
    setBackup(file)
    onRestoring(file !== null)
  }
  if (backup && gateway) return <RestoreBotForm gateway={gateway} backup={backup} back={() => restoring(null)} onDone={onDone} />
  const choose = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (file) void use(file)
    })
    input.click()
  }
  const working = (on: boolean) => {
    setCreating(on)
    onBusy(on)
  }
  const submit = async () => {
    if (!canCreate || !gateway) return
    working(true)
    setProblem(null)
    try {
      const bot = await createBot(gateway, typed, about.trim() || null, picture, look)
      forget()
      working(false)
      const note = newBotNote(bot, typed.title)
      if (note) setMade({ bot, note })
      else onDone(bot.id)
    } catch (error) {
      setProblem(`The Bot wasn’t made. ${describeError(error)}`)
      working(false)
    }
  }
  const locked = creating || made !== null
  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (made) onDone(made.bot.id)
        else void submit()
      }}
    >
      <div {...drop.handlers} className="relative self-center rounded-full" role="img" aria-label={picture ? 'Chosen picture' : 'The Bot’s face'}>
        <AgentAvatar contact={{ id: 'new', kind: 'agent', activity: 'idle', details: undefined, ...look }} size={96} picture={picture} showsStatus={false} />
        {drop.isTarget && <span className="absolute inset-0 rounded-full border-2 border-dashed border-ink/40" aria-hidden="true" />}
      </div>
      {!made && (
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <BotNameField id={ids.name} name={name} problem={nameProblem} onName={(next) => edit({ name: next })} autoFocus />
          <BotField id={ids.about} label="What it’s for" optional>
            <Textarea
              id={ids.about}
              dir="auto"
              value={about}
              rows={2}
              className={`max-h-40 min-h-[68px] resize-none py-2.5 ${botFieldClass}`}
              placeholder="Say in a line or two what it does for you"
              onChange={(event) => edit({ about: event.target.value })}
            />
          </BotField>
          <div className="flex flex-col gap-1.5">
            <span className="flex min-h-6 items-center justify-between gap-3 px-1 text-[13px] text-secondary-ink">
              {picture ? 'Picture' : 'Face'}
              <span className="flex gap-4">
                {picture && (
                  <button type="button" className={pictureLink} onClick={() => edit({ picture: null })}>
                    Remove
                  </button>
                )}
                <button type="button" className={pictureLink} onClick={choose}>
                  {picture ? 'Change Picture…' : 'Use a Picture…'}
                </button>
              </span>
            </span>
            <LookPicker shape={look.shape} tint={look.tint} showsShapes={!picture} disabled={locked} onChange={(change) => edit({ look: { ...look, ...change } })} />
          </div>
        </fieldset>
      )}
      {made && (
        <p className="px-1 text-center text-[14px] whitespace-pre-wrap text-ink" role="status">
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
        cancel={
          made
            ? null
            : {
                title: 'Cancel',
                perform: () => {
                  forget()
                  onDone()
                }
              }
        }
        action={made ? 'Open Chat' : 'Create'}
        busy={creating ? 'Creating…' : null}
        enabled={made !== null || canCreate}
      />
      {gateway && !made && (
        <div className="-my-2 flex flex-wrap items-center justify-center gap-x-5">
          {gateway.contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length > 1 && (
            <Button type="button" variant="link" className={quietLink} onClick={onRoom} disabled={creating}>
              New Room…
            </Button>
          )}
          <RestoreEntry gateway={gateway} pick={restoring} problem={setProblem} disabled={creating} />
        </div>
      )}
    </form>
  )
}

const pictureLink =
  'relative cursor-pointer rounded-sm text-ink outline-none after:absolute after:-inset-2 pointer-coarse:after:-inset-y-3 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50 disabled:no-underline'

/** New Bot, as the shell opens it (+ › New Bot…, ⌘K, ⌃⌘N); `onCreated` opens the new Bot's chat. */
export function NewBotDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (contactId: string) => void }) {
  const shell = useShell()
  const [restoring, setRestoring] = useState(false)
  // Closing while it's being made would leave you not knowing whether it was.
  const busy = useRef(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy.current) return
        if (!next) setRestoring(false)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-card bg-floating p-5 shadow-float sm:max-w-[420px]" onInteractOutside={(event) => event.preventDefault()}>
        <DialogTitle className="text-center text-[16px] font-medium">{restoring ? 'Restore Bot' : 'New Bot'}</DialogTitle>
        <DialogDescription className="sr-only">{restoring ? 'A backup becomes a new Bot.' : 'A name and a face, and what it’s for if you like.'}</DialogDescription>
        <NewBotForm
          onRestoring={setRestoring}
          onRoom={() => {
            onOpenChange(false)
            shell.newRoom()
          }}
          onBusy={(on) => (busy.current = on)}
          onDone={(contactId) => {
            setRestoring(false)
            onOpenChange(false)
            if (contactId) onCreated?.(contactId)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
