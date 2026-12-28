/**
 * A Bot's instructions: the profile's SOUL.md, read when the page opens and replaced on Save. If it
 * changed on the gateway since, it says so rather than write over it.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { readInstructions, saveInstructions } from '@/model/bots/editing'
import { useDraft } from '@/features/profile/drafts'
import type { ProfilePageProps } from '@/features/profile/extensions'
import { FieldNote, ProfileFailure, ProfileForm, ProfileLoading, ProfileSection } from '@/features/profile/ProfileParts'
import { SaveBar, useSaveState } from '@/features/profile/SaveBar'

type Read = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; text: string }

export function InstructionsPage({ gateway, contact }: ProfilePageProps) {
  const [read, setRead] = useState<Read>({ kind: 'loading' })
  const unavailable = gateway.botEditingUnavailable
  const contactId = contact.id
  const load = useCallback(async () => {
    const current = gateway.contact(contactId)
    if (!current) return
    try {
      const text = await readInstructions(gateway, current)
      setRead({ kind: 'ready', text })
    } catch (error) {
      // What's already on the page stays.
      setRead((was) => (was.kind === 'ready' ? was : { kind: 'failed', message: `Couldn’t load the instructions. ${describeError(error)}` }))
    }
  }, [gateway, contactId])
  // Again when the gateway comes back.
  useEffect(() => void load(), [load, unavailable])
  if (read.kind !== 'ready') {
    return (
      <ProfileForm>
        <ProfileSection>{read.kind === 'loading' ? <ProfileLoading label="Loading the instructions" /> : <ProfileFailure message={read.message} retry={load} />}</ProfileSection>
      </ProfileForm>
    )
  }
  return <Editor gateway={gateway} contact={contact} saved={read.text} unavailable={unavailable} setSaved={(text) => setRead({ kind: 'ready', text })} />
}

function Editor({ gateway, contact, saved, unavailable, setSaved }: ProfilePageProps & { saved: string; unavailable: string | null; setSaved: (text: string) => void }) {
  const draft = useDraft(gateway.id, contact.id, 'instructions', saved)
  const [state, setState] = useSaveState()
  const [problem, setProblem] = useState<string | null>(null)
  /** What the gateway has now, when it isn't what this page opened with. */
  const [theirs, setTheirs] = useState<string | null>(null)
  const canSave = draft.isDirty && unavailable === null && state !== 'saving'
  const save = async (over = false) => {
    if (!canSave) return
    const text = draft.text
    setState('saving')
    setProblem(null)
    try {
      const current = over ? saved : await readInstructions(gateway, contact)
      if (current !== saved) {
        setTheirs(current)
        setState('idle')
        return
      }
      await saveInstructions(gateway, contact, text)
      setTheirs(null)
      setSaved(text)
      draft.clear()
      setState('saved')
    } catch (error) {
      setProblem(`That wasn’t saved. ${describeError(error)}`)
      setState('idle')
    }
  }
  return (
    <ProfileForm className="min-h-full pb-0">
      <Textarea
        aria-label={`${contact.name}’s instructions`}
        dir="auto"
        className="min-h-72 flex-1 resize-none rounded-xl bg-surface px-3.5 py-3 leading-relaxed shadow-none"
        value={draft.text}
        disabled={unavailable !== null}
        readOnly={state === 'saving'}
        placeholder={`Tell ${contact.name} who it is and how to work`}
        onChange={(event) => draft.type(event.target.value)}
      />
      {theirs !== null ? (
        <div role="alert" className="flex flex-col gap-2.5 rounded-xl bg-needs-you-fill px-3.5 py-3 text-[13.5px] text-needs-you-ink">
          <p>These were changed somewhere else while you were writing.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" className="rounded-full pointer-coarse:h-11" onClick={() => void save(true)}>
              Save Mine
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="rounded-full pointer-coarse:h-11"
              onClick={() => {
                draft.clear()
                setSaved(theirs)
                setTheirs(null)
              }}
            >
              Use the Other Version
            </Button>
          </div>
        </div>
      ) : problem ? (
        <FieldNote tone="danger">{problem}</FieldNote>
      ) : (
        <FieldNote>{unavailable ?? 'New chats follow what you save here.'}</FieldNote>
      )}
      <SaveBar dirty={draft.isDirty} state={state} canSave={canSave && theirs === null} onSave={() => void save()} onDiscard={() => { draft.clear(); setTheirs(null); setProblem(null) }} />
    </ProfileForm>
  )
}
