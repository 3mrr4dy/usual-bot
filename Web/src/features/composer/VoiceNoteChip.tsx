/**
 * Port of `VoiceNoteTile` in UsualUI/Thread/VoiceNotes.swift: a voice note waiting in the box, with
 * what the Bot's speech-to-text heard in it.
 */
import { AudioLines } from 'lucide-react'
import { shownDirection } from '@/features/composer/composerBidi'
import type { Attachment } from '@/model/chat/attachment'
import { noteClock, transcriptLine, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

/** A voice note waiting in the box: its length, and what the Bot's speech-to-text heard in it. */
export function VoiceNoteChip({ attachment, recorder }: { attachment: Attachment; recorder: VoiceNoteRecorder }) {
  const length = recorder.durations.get(attachment.id)
  const title = length === undefined ? 'Voice note' : `Voice note, ${noteClock(length)}`
  const line = transcriptLine(recorder.transcripts.get(attachment.id))
  return (
    <span role="img" aria-label={line ? `${title}. ${line}` : title} className="composer-tile flex items-center gap-2.5 pr-7 pl-3">
      <AudioLines className="size-5 shrink-0 text-secondary-ink" aria-hidden="true" />
      <span className="flex max-w-[210px] min-w-0 flex-col">
        <span className="truncate text-[13px] leading-[18px] text-ink">{title}</span>
        {line && <span dir={shownDirection(line)} className="line-clamp-2 text-[11.5px] leading-[15px] text-secondary-ink">{line}</span>}
      </span>
    </span>
  )
}
