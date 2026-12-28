/**
 * Port of the views in UsualUI/Thread/VoiceNotes.swift: the row while a voice note records (✕,
 * how long and how loud, Stop). The note waiting in the box is `VoiceNoteChip`.
 */
import { Square, X } from 'lucide-react'
import { useEffect } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { BoxButton } from '@/features/composer/boxButton'
import { useEscape } from '@/features/composer/escape'
import { LevelBars } from '@/features/voice/LevelBars'
import { cn } from '@/lib/utils'
import type { Attachment } from '@/model/chat/attachment'
import { profileOf } from '@/model/contact'
import { GatewayStore } from '@/model/gateway/store'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { voiceServices } from '@/model/voice/services'
import { noteClock, VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

/** Each conversation's recorder, with what was heard in the notes waiting in its box while you're in another. */
const recorders = new Map<string, Map<string, VoiceNoteRecorder>>()
GatewayStore.onWipe((gatewayId) => void recorders.delete(gatewayId))

function recorderFor(gatewayId: string, conversation: string): VoiceNoteRecorder {
  let ofGateway = recorders.get(gatewayId)
  if (!ofGateway) recorders.set(gatewayId, (ofGateway = new Map()))
  let recorder = ofGateway.get(conversation)
  if (!recorder) ofGateway.set(conversation, (recorder = new VoiceNoteRecorder()))
  return recorder
}

/**
 * The box's recorder: one per conversation, and a recording stops when the box moves on. Notes are
 * heard by `contactId`'s Bot's speech-to-text, as its dictation is.
 */
export function useVoiceNoteRecorder(conversation: string, gatewayId: string, contactId: string | null): { recorder: VoiceNoteRecorder; start: (add: (files: Attachment[]) => void) => void } {
  const recorder = useModel(recorderFor(gatewayId, conversation))
  const gateway = useGateway(gatewayId)
  useEffect(
    () => () => {
      recorder.cancel()
      recorder.dismissProblem()
      // Said already: coming back to the chat isn't news of it.
      recorder.announcement = ''
    },
    [recorder]
  )
  useEffect(() => {
    if (recorder.announcement) announce(recorder.announcement)
  }, [recorder.announcement])
  const start = (add: (files: Attachment[]) => void) => {
    const contact = gateway && contactId ? gateway.contact(contactId) : null
    recorder.start(gateway ? voiceServices(gateway).transcriber : null, contact && contact.kind !== 'room' ? profileOf(contact) : null, add)
  }
  return { recorder, start }
}

/** The ✕ that starts the row while a voice note records: the recording goes. */
export function VoiceNoteCancelButton({ recorder, size, done }: { recorder: VoiceNoteRecorder; size: number; done: () => void }) {
  const discard = () => {
    recorder.cancel()
    announce('Voice note discarded')
    done()
  }
  useEscape(discard)
  return (
    <BoxButton label="Discard voice note" size={size} onClick={discard}>
      <X className="size-4" aria-hidden="true" />
    </BoxButton>
  )
}

/** Stops the recording and puts the note in the box, to send with Send. */
export function VoiceNoteStopButton({ recorder, size, done }: { recorder: VoiceNoteRecorder; size: number; done: () => void }) {
  return (
    <BoxButton
      label="Stop recording"
      filled
      size={size}
      disabled={recorder.phase !== 'recording'}
      onClick={() => {
        void recorder.finish()
        done()
      }}
    >
      <Square className="size-3 fill-current" aria-hidden="true" />
    </BoxButton>
  )
}

/** How long the note is so far, and how loud, between the ✕ and Stop. */
export function VoiceNoteLevels({ recorder }: { recorder: VoiceNoteRecorder }) {
  const clock = noteClock(recorder.seconds)
  return (
    <div role="status" aria-label={`Recording a voice note, ${clock}`} className="flex min-w-0 flex-1 items-center gap-2 px-1">
      <span className={cn('size-2 shrink-0 rounded-full bg-danger', recorder.phase !== 'recording' && 'opacity-30')} aria-hidden="true" />
      <span className="text-[13px] text-ink tabular-nums" aria-hidden="true">
        {clock}
      </span>
      <LevelBars levels={recorder.levels} height={26} className="motion-reduce:invisible" />
    </div>
  )
}

/** Why a note didn't start or wasn't kept, under the box's row. */
export function VoiceNoteProblem({ recorder }: { recorder: VoiceNoteRecorder }) {
  if (recorder.problem === null) return null
  return (
    <div role="alert" className="flex items-start gap-2 px-2 text-[12.5px] leading-snug">
      <p className="min-w-0 flex-1 py-1 text-ink">{recorder.problem}</p>
      <Button type="button" size="sm" variant="ghost" onClick={() => recorder.dismissProblem()}>
        OK
      </Button>
    </div>
  )
}
