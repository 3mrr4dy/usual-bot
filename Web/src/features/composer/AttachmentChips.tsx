/**
 * Port of `AttachmentChips` in UsualUI/Thread/Attachments.swift: files waiting in the message box, as
 * tiles of one height above the text, each with a button to remove it. An image shows itself, and
 * pressing it marks it up before it goes (`MarkupDialog`); a long paste its first line
 * (`PastedTextChip`), a voice note what was heard in it (`VoiceNoteChip`), and anything else its name,
 * kind and size. While they go up, each says how far along it is; one that couldn't says why.
 */
import { Check, CircleAlert, LoaderCircle, Pencil, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { tooLargeNote } from '@/features/composer/attachments'
import { MarkupDialog } from '@/features/composer/MarkupDialog'
import { PastedTextChip } from '@/features/composer/PastedTextChip'
import { VoiceNoteChip } from '@/features/composer/VoiceNoteChip'
import { FileName } from '@/features/files/FileName'
import { fileLook } from '@/features/files/fileLook'
import { cn } from '@/lib/utils'
import { type Attachment, attachmentKind } from '@/model/chat/attachment'
import { Markup } from '@/model/chat/markup'
import { byteCount, isPasted, shownFileName } from '@/model/chat/pastedText'
import type { UploadState } from '@/model/chat/threadSending'
import { isVoiceNote } from '@/model/chat/voiceNote'
import type { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

/** What a long paste's chip can do: change its text (empty removes it), or put it back in the message. */
export interface PasteActions {
  save: (attachment: Attachment, text: string) => void
  putBack: (attachment: Attachment, text: string) => void
}

export function AttachmentChips({
  attachments,
  onRemove,
  pastes,
  voiceNotes,
  uploads,
  onReplace
}: {
  attachments: Attachment[]
  onRemove: (attachment: Attachment) => void
  pastes: PasteActions
  /** What the Bot's speech-to-text heard in a voice note waiting here. */
  voiceNotes: VoiceNoteRecorder
  /** How far each file has got, by its ID, while they go up and after one couldn't. */
  uploads: ReadonlyMap<string, UploadState>
  /** Puts a marked-up picture in its original's place; pictures can be marked up with it. */
  onReplace: ((attachment: Attachment) => void) | null
}) {
  /** The picture being marked up. */
  const [marking, setMarking] = useState<Attachment | null>(null)
  /** Marked-up pictures' originals and marks, by ID, to carry on from. */
  const [marked, setMarked] = useState<Record<string, { original: Attachment; markup: Markup }>>({})
  const before = marking ? marked[marking.id] : undefined
  /** The box opens around the first ones; one that joins them pops in. */
  const [first] = useState(() => new Set(attachments.map((file) => file.id)))
  const list = useRef<HTMLUListElement>(null)
  const count = attachments.length
  const shownCount = useRef(count)
  useEffect(() => {
    // The one just added is in view, whichever way the page reads.
    if (count > shownCount.current) list.current?.lastElementChild?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    shownCount.current = count
  }, [count])
  return (
    <>
      {marking && onReplace && (
        <MarkupDialog
          original={before?.original ?? marking}
          markup={before?.markup ?? new Markup()}
          onClose={() => setMarking(null)}
          done={(copy, markup) => {
            const original = before?.original ?? marking
            // The marked-up copy in the picture's place, or the original back when the marks were all taken away.
            onReplace(copy ?? original)
            setMarked(({ [marking.id]: _, ...rest }) => (copy ? { ...rest, [copy.id]: { original, markup } } : rest))
          }}
        />
      )}
      <ul ref={list} className="composer-files" aria-label="Files to send">
        {attachments.map((attachment) => {
          const upload = uploads.get(attachment.id)
          const going = upload?.kind === 'waiting' || upload?.kind === 'sending' || upload?.kind === 'sent'
          return (
            <li key={attachment.id} className={cn('group/file relative shrink-0', !first.has(attachment.id) && 'composer-pop')}>
              {isPasted(attachment.name) ? (
                <PastedTextChip attachment={attachment} save={(text) => pastes.save(attachment, text)} putBack={(text) => pastes.putBack(attachment, text)} />
              ) : isVoiceNote(attachment.name) ? (
                <VoiceNoteChip attachment={attachment} recorder={voiceNotes} />
              ) : (
                <AttachmentTile attachment={attachment} problem={upload?.kind === 'failed' ? upload.why : null} markUp={onReplace && !going ? () => setMarking(attachment) : null} />
              )}
              {going ? (
                <UploadMark state={upload.kind} />
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${isVoiceNote(attachment.name) ? 'voice note' : shownFileName(attachment.name)}`}
                  onClick={() => onRemove(attachment)}
                  className="composer-press composer-remove"
                >
                  <X className="size-3" strokeWidth={2.5} aria-hidden="true" />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** Over a file on its way: a dimmed tile that spins while it goes up, and is ticked once it's there. */
function UploadMark({ state }: { state: 'waiting' | 'sending' | 'sent' }) {
  return (
    <span role="img" aria-label={state === 'sent' ? 'Uploaded' : state === 'sending' ? 'Uploading' : 'Waiting to upload'} className="composer-upload">
      {state === 'sending' && <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />}
      {state === 'sent' && <Check className="size-5" strokeWidth={2.5} aria-hidden="true" />}
    </span>
  )
}

/** One waiting file: an image as a thumbnail, anything else by name. One that's too large, or couldn't go up, says so. */
function AttachmentTile({ attachment, problem, markUp }: { attachment: Attachment; problem: string | null; markUp: (() => void) | null }) {
  const isImage = attachmentKind(attachment) === 'image'
  const [url, setUrl] = useState<string | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  useEffect(() => {
    if (!isImage) return
    const made = URL.createObjectURL(attachment.data)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [attachment.data, isImage])
  const wrong = tooLargeNote(attachment) ?? problem
  if (isImage && !unreadable && !wrong) {
    const picture = url && <img src={url} alt={markUp ? '' : `Image ${attachment.name}`} draggable={false} className="size-full object-cover" onError={() => setUnreadable(true)} />
    if (!markUp) return <span className="composer-tile block w-16">{picture}</span>
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={`Mark Up ${attachment.name}`} aria-description="Draw on it and add numbered notes before it goes" onClick={markUp} className="composer-tile group/picture relative block w-16 cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {picture}
            <span className="composer-pencil" aria-hidden="true">
              <Pencil className="size-3" strokeWidth={2.25} />
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Mark up {attachment.name}</TooltipContent>
      </Tooltip>
    )
  }
  const { Icon, tone, word } = fileLook(attachment.name)
  return (
    <span className="composer-tile flex max-w-[240px] items-center gap-2.5 pr-7 pl-3" aria-label={`${isImage ? 'Image' : 'File'} ${attachment.name}${wrong ? `. ${wrong}` : ''}`} role="img">
      {wrong ? <CircleAlert className="size-5 shrink-0 text-danger" aria-hidden="true" /> : <Icon className={cn('size-5 shrink-0', tone)} strokeWidth={1.75} aria-hidden="true" />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <FileName name={attachment.name} className="text-[13px] leading-[18px] text-ink" />
        <span className={cn('text-[11.5px] leading-[15px]', wrong ? 'line-clamp-2 text-danger' : 'truncate text-secondary-ink')}>{wrong ?? `${word}, ${byteCount(attachment.data.size)}`}</span>
      </span>
    </span>
  )
}
