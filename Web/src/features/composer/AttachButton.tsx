/**
 * Port of `AttachButton` in UsualUI/Thread/Attachments.swift: the + at the start of the message box.
 * On a wide page it offers Choose Files and, in a chat, Record Voice Note, as the Mac does, and Add
 * What's on Screen where the browser can share it (`screenSnapshot.ts`); on a phone Photo Library,
 * Take Photo, Scan Document, Choose File and Record Voice Note, as the iPhone app does. Both offer
 * Saved Prompts, all the + has where files can't go. Scan Document is the browser's camera, one
 * photo (`scannedName`).
 */
import { AudioLines, Bookmark, Camera, Paperclip, Images, type LucideIcon, MonitorUp, Plus, ScanLine } from 'lucide-react'
import { useRef } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { attachmentsFrom, scannedName } from '@/features/composer/attachments'
import { discButton } from '@/features/composer/boxButton'
import type { Attachment } from '@/model/chat/attachment'

export function AttachButton({
  phone,
  size,
  onAdd,
  onVoiceNote,
  onScreen,
  onSavedPrompts
}: {
  phone: boolean
  size: number
  /** `null` where files can't go, as in rooms. */
  onAdd: ((files: Attachment[]) => void) | null
  /** Record Voice Note, where a note can go: in a chat, with no call, dictation, edit or note already in the box. */
  onVoiceNote: (() => void) | null
  /** Add What's on Screen, on a wide page where the browser shares the screen. */
  onScreen: (() => void) | null
  /** Saved Prompts…, which opens a dialog. */
  onSavedPrompts: (() => void) | null
}) {
  const any = useRef<HTMLInputElement>(null)
  const photos = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const scan = useRef<HTMLInputElement>(null)
  // What was picked puts the keyboard where it's wanted next: the closing menu mustn't hand it back to +.
  const leavesFocus = useRef(false)
  const take = async (input: HTMLInputElement, scanned = false) => {
    if (!input.files?.length) return
    const picked = await attachmentsFrom(Array.from(input.files))
    input.value = ''
    onAdd?.(scanned ? picked.map((file) => ({ ...file, name: scannedName(file.name) })) : picked)
  }
  const item = (Icon: LucideIcon, label: string, run: () => void, movesFocus = false) => (
    <DropdownMenuItem
      onSelect={() => {
        leavesFocus.current = movesFocus
        run()
      }}
    >
      <Icon aria-hidden="true" />
      {label}
    </DropdownMenuItem>
  )
  return (
    <>
      <input ref={any} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={photos} type="file" accept="image/*" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget)} />
      <input ref={scan} type="file" accept="image/*" capture="environment" hidden tabIndex={-1} aria-hidden="true" onChange={(event) => void take(event.currentTarget, true)} />
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Attach" className={discButton} style={{ width: size, height: size }}>
                <Plus className="size-5" strokeWidth={2} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top">{onAdd ? 'Attach files, or add a saved prompt' : 'Saved prompts'}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={10}
          className="min-w-[202px]"
          onCloseAutoFocus={(event) => {
            // Nor when you're typing again before the menu has faded out.
            if (leavesFocus.current || document.activeElement instanceof HTMLTextAreaElement) event.preventDefault()
            leavesFocus.current = false
          }}
        >
          {onAdd && phone && (
            <>
              {item(Images, 'Photo Library', () => photos.current?.click())}
              {item(Camera, 'Take Photo', () => camera.current?.click())}
              {item(ScanLine, 'Scan Document', () => scan.current?.click())}
            </>
          )}
          {onAdd && item(Paperclip, phone ? 'Choose File' : 'Attach files', () => any.current?.click())}
          {onVoiceNote && item(AudioLines, 'Record Voice Note', onVoiceNote, true)}
          {onScreen && item(MonitorUp, 'Add What’s on Screen…', onScreen, true)}
          {onSavedPrompts && (
            <>
              {onAdd && <DropdownMenuSeparator />}
              {item(Bookmark, 'Saved Prompts…', onSavedPrompts, true)}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
