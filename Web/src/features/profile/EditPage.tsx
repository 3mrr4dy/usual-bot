/**
 * Edit Profile: a Bot's face, name and what it's for, on one page of its profile. A colour or shape
 * is saved as you pick it; words wait for Save, and what's typed is kept until then (`drafts.ts`).
 */
import { useId, useRef, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { botGlyph } from '@/components/avatar/glyphShape'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { type BotLook } from '@/model/roster/botMetaWrite'
import { describeBot, longestBotName, renameBot, setBotLook } from '@/model/bots/editing'
import { type Contact, isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { applyBotPicture, chooseBotPicture, removePicture, usePictureDrop } from '@/features/profile/BotEditing'
import { BotField, botFieldClass, BotNameField } from '@/features/profile/BotForm'
import { useDraft } from '@/features/profile/drafts'
import type { ProfilePageProps } from '@/features/profile/extensions'
import { LookPicker } from '@/features/profile/LookPicker'
import { FieldNote, ProfileForm, ProfileSection } from '@/features/profile/ProfileParts'
import { SaveBar, useSaveState } from '@/features/profile/SaveBar'

const hex = (channels: string) => `#${(channels.match(/\d+/g) ?? []).map((value) => Number(value).toString(16).padStart(2, '0')).join('')}`

/** The colour and shape shown now, chosen or not. */
export function shownLook(contact: Contact): Required<BotLook> {
  const glyph = botGlyph(contact.id, contact.tint, isMainBot(contact), contact.shape)
  return { shape: glyph.form, tint: glyph.body.startsWith('#') ? glyph.body : hex(glyph.body) }
}

/** Saves the look picked last. Picks made while one is being saved go together, after it. */
function useLookSaving(gateway: GatewayModel, contact: Contact) {
  const [picked, setPicked] = useState<BotLook>({})
  const [problem, setProblem] = useState<string | null>(null)
  const waiting = useRef<BotLook | null>(null)
  const saving = useRef(false)
  const save = async () => {
    saving.current = true
    while (waiting.current) {
      const look = waiting.current
      waiting.current = null
      try {
        await setBotLook(gateway, contact, look)
      } catch (error) {
        waiting.current = null
        setProblem(`That wasn’t saved. ${describeError(error)}`)
      }
    }
    saving.current = false
    // From here the Bot itself has it, or keeps what it had.
    setPicked({})
  }
  const pick = (look: BotLook) => {
    setProblem(null)
    setPicked((current) => ({ ...current, ...look }))
    waiting.current = { ...waiting.current, ...look }
    if (!saving.current) void save()
  }
  return { look: { ...shownLook(contact), ...picked }, problem, pick }
}

export function EditPage({ gateway, contact }: ProfilePageProps) {
  const unavailable = gateway.botEditingUnavailable
  const about = contact.details?.description ?? ''
  const name = useDraft(gateway.id, contact.id, 'name', contact.name)
  const description = useDraft(gateway.id, contact.id, 'about', about)
  const [state, setState] = useSaveState()
  const [problem, setProblem] = useState<string | null>(null)
  const face = useLookSaving(gateway, contact)
  const ids = { name: useId(), about: useId() }
  const drop = usePictureDrop(unavailable === null, (file) => void applyBotPicture(gateway, contact, file))
  const typed = name.text.trim()
  const nameProblem = typed === '' ? 'Give your Bot a name.' : typed.length > longestBotName ? `Use ${longestBotName} characters or fewer.` : null
  const dirty = name.isDirty || description.isDirty
  const canSave = dirty && nameProblem === null && unavailable === null && state !== 'saving'
  const discard = () => {
    name.clear()
    description.clear()
    setProblem(null)
  }
  const save = async () => {
    if (!canSave) return
    setState('saving')
    setProblem(null)
    try {
      if (name.isDirty) await renameBot(gateway, contact, typed)
      name.clear()
      if (description.isDirty) await describeBot(gateway, contact, description.text)
      description.clear()
      setState('saved')
    } catch (error) {
      // What didn't save is still in its field.
      setProblem(`That wasn’t saved. ${describeError(error)}`)
      setState('idle')
    }
  }
  // Read-only while saving, not off, which would drop keyboard focus.
  const locked = { disabled: unavailable !== null, readOnly: state === 'saving' }
  return (
    <form
      className="flex min-h-full flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <ProfileForm className="flex-1 pb-0">
        <div className="flex flex-col items-center gap-3 pt-1">
          <div {...drop.handlers} className="relative rounded-full">
            <AgentAvatar contact={{ ...contact, ...face.look, activity: 'idle' }} size={88} showsStatus={false} />
            {drop.isTarget && <span className="absolute inset-0 rounded-full border-2 border-dashed border-ink/40" aria-hidden="true" />}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" size="sm" className="rounded-full pointer-coarse:h-11 pointer-coarse:px-4" disabled={unavailable !== null} onClick={() => chooseBotPicture(gateway, contact)}>
              {contact.picture ? 'Change Picture…' : 'Choose Picture…'}
            </Button>
            {contact.picture && (
              <Button type="button" variant="secondary" size="sm" className="rounded-full pointer-coarse:h-11 pointer-coarse:px-4" disabled={unavailable !== null} onClick={() => removePicture(gateway, contact)}>
                Remove
              </Button>
            )}
          </div>
        </div>
        {unavailable && <FieldNote>{unavailable}</FieldNote>}
        <BotNameField id={ids.name} name={name.text} problem={nameProblem} emptyIsWrong {...locked} onName={name.type} />
        <BotField id={ids.about} label="What it’s for">
          <Textarea
            id={ids.about}
            dir="auto"
            className={`max-h-60 min-h-20 resize-none py-2.5 ${botFieldClass}`}
            value={description.text}
            {...locked}
            placeholder="Say in a line or two what it does for you"
            onChange={(event) => description.type(event.target.value)}
          />
        </BotField>
        {/* The main Bot has a face and colour of its own. */}
        {!isMainBot(contact) && (
          <ProfileSection title={contact.picture ? 'Chat colour' : 'Face'} plain footer={face.problem && <FieldNote tone="danger">{face.problem}</FieldNote>}>
            <LookPicker shape={face.look.shape} tint={face.look.tint} showsShapes={!contact.picture} disabled={unavailable !== null} onChange={face.pick} />
          </ProfileSection>
        )}
        {problem && <FieldNote tone="danger">{problem}</FieldNote>}
        <SaveBar dirty={dirty} state={state} canSave={canSave} onSave={() => void save()} onDiscard={discard} />
      </ProfileForm>
    </form>
  )
}
