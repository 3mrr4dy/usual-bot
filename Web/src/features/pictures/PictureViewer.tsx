/**
 * Port of UsualUI/Pictures/PictureViewer.swift, PictureViewerPresenting.swift and
 * PictureActions.swift: one picture full size over the page, with next and previous through its
 * chat's others (`picturesIn`). It grows out of the tile you clicked and goes back into it
 * (pictureFlight.ts). ← and →, Esc, + and − and 0 work it, and PictureStage.tsx has what a pointer,
 * a finger and a wheel do. Only the picture shown is fetched.
 */
import { ChevronLeft, ChevronRight, Copy, Download, MessageSquareText, X, ZoomIn, ZoomOut } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FileName } from '@/features/files/FileName'
import { saveFile } from '@/features/files/saveFile'
import { type ChatPicture, fullSize, isZoomed, type MemberOf, pictureAlone, pictureCaption, pictureIndex, picturesIn, type PictureZoom, spokenPicture, toggledZoom, zoomedTo, zoomStep } from '@/features/pictures/chatPictures'
import { tileShowing, usePictureFlight } from '@/features/pictures/pictureFlight'
import { PictureStage } from '@/features/pictures/PictureStage'
import { useShellNavigation } from '@/features/shell/navigation'
import { MediaContext, useMediaSource } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import './pictures.css'

export interface PictureShowing {
  /** Oldest first. */
  pictures: ChatPicture[]
  start: number
  chatName: string
  contactId: string
  /** The tile it was opened from: it grows out of it, and focus goes back there. */
  from: HTMLElement | null
  /** Closes what the viewer was opened over, on the way to a picture's chat. */
  leaveTo?: () => void
}

/**
 * A chat's or room's picture viewer: `open` shows a picture among the chat's others, or alone when
 * it isn't one of them; `viewer` goes inside the conversation's `MediaContext`.
 */
export function usePictureViewer(items: readonly TranscriptItem[], chatName: string, contactId: string, memberOf?: MemberOf): { open: (path: string, profile: string | null, from?: HTMLElement | null) => void; viewer: ReactNode } {
  const [showing, setShowing] = useState<PictureShowing | null>(null)
  const latest = useRef({ items, chatName, contactId, memberOf })
  useEffect(() => {
    latest.current = { items, chatName, contactId, memberOf }
  })
  const open = useCallback((path: string, profile: string | null, from: HTMLElement | null = null) => {
    const { items, chatName, contactId, memberOf } = latest.current
    const pictures = picturesIn(items, memberOf)
    const start = pictureIndex(pictures, path, profile)
    setShowing(start === null ? { pictures: [pictureAlone(path, profile)], start: 0, chatName, contactId, from } : { pictures, start, chatName, contactId, from })
  }, [])
  const viewer = showing && <PictureViewer showing={showing} close={() => setShowing(null)} />
  return { open, viewer }
}

// The Mac's are Liquid Glass. Dark here, so the white icon reads over a light picture too.
const glass = 'ui-press relative flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md outline-none transition-[background-color,scale] duration-150 after:absolute after:-inset-1 hover:bg-black/60 focus-visible:ring-[3px] focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-50'

export function PictureViewer({ showing, close }: { showing: PictureShowing; close: () => void }) {
  const source = useMediaSource()
  const navigation = useShellNavigation()
  const [index, setIndex] = useState(showing.start)
  const [direction, setDirection] = useState<-1 | 0 | 1>(0)
  const [zoom, setZoom] = useState<PictureZoom>(fullSize)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const { pictures, chatName } = showing
  const picture = pictures[Math.min(index, pictures.length - 1)]
  // A member's picture is read from its own profile.
  const pictureSource = useMemo(() => (source ? { ...source, profile: picture.profile ?? source.profile } : null), [source, picture.profile])
  const tileOf = useCallback(() => (index === showing.start && showing.from?.isConnected ? showing.from : tileShowing(picture.path)), [index, showing, picture.path])
  const { room, stage, arrive, leave, follow } = usePictureFlight({ tileOf, isStart: index === showing.start && direction === 0, close })

  const step = (by: -1 | 1) => {
    const next = index + by
    if (next < 0 || next >= pictures.length) return
    setIndex(next)
    setDirection(by)
    setZoom(fullSize)
    setBlob(null)
    announce(spokenPicture(pictures[next], next, pictures.length, chatName))
  }

  useEffect(() => {
    if (note === null) return
    const timer = setTimeout(() => setNote(null), 1600)
    return () => clearTimeout(timer)
  }, [note])
  const tell = (text: string) => {
    setNote(text)
    announce(text)
  }

  const copy = () => {
    if (!blob) return
    void copyPicture(blob).then((copied) => tell(copied ? 'Copied' : 'Couldn’t copy the picture. Your browser didn’t allow it.'))
  }

  const download = () => {
    if (!blob) return
    saveFile(blob, picture.name)
    tell('Downloaded')
  }

  const showInChat = picture.itemId === null ? null : () => {
    close()
    showing.leaveTo?.()
    navigation.openContact(picture.contactId ?? showing.contactId, { messageId: picture.itemId ?? undefined, replace: true })
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey
    const plain = !command && !event.altKey && !event.shiftKey
    if (plain && event.key === 'ArrowLeft') step(-1)
    else if (plain && event.key === 'ArrowRight') step(1)
    else if (event.key === '+' || event.key === '=') setZoom((current) => zoomedTo(current, current.scale * zoomStep))
    else if (event.key === '-') setZoom((current) => zoomedTo(current, current.scale / zoomStep))
    else if (event.key === '0') setZoom(fullSize)
    else if (command && event.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) copy()
    else return
    event.preventDefault()
  }

  const zoomed = isZoomed(zoom)
  const actions = (
    <>
      <button type="button" aria-label={zoomed ? 'Zoom Out' : 'Zoom In'} title={zoomed ? 'Zoom Out' : 'Zoom In'} onClick={() => setZoom(toggledZoom)} disabled={!blob} className={glass}>
        {zoomed ? <ZoomOut className="size-4" aria-hidden="true" /> : <ZoomIn className="size-4" aria-hidden="true" />}
      </button>
      {showInChat && (
        <button type="button" aria-label="Show in Chat" title="Show in Chat" onClick={showInChat} className={glass}>
          <MessageSquareText className="size-4" aria-hidden="true" />
        </button>
      )}
      <button type="button" aria-label="Copy" title="Copy" onClick={copy} disabled={!blob} className={glass}>
        <Copy className="size-4" aria-hidden="true" />
      </button>
      <button type="button" aria-label="Download" title="Download" onClick={download} disabled={!blob} className={glass}>
        <Download className="size-4" aria-hidden="true" />
      </button>
    </>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        ref={room}
        showCloseButton={false}
        onKeyDown={onKeyDown}
        onCloseAutoFocus={(event) => {
          const tile = tileOf() ?? showing.from
          if (!tile?.isConnected) return
          event.preventDefault()
          tile.focus({ preventScroll: true })
        }}
        // The same dark room in light and dark, as Photos shows pictures.
        className="picture-room top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-transparent p-0 text-white shadow-none sm:max-w-none"
      >
        <div className="picture-dark absolute inset-0 bg-black/92" aria-hidden="true" />
        <MediaContext.Provider value={pictureSource}>
          <PictureStage key={picture.id} ref={stage} picture={picture} direction={direction} zoom={zoom} setZoom={setZoom} onBlob={setBlob} step={step} close={leave} follow={follow} onDrawn={arrive} label={spokenPicture(picture, index, pictures.length, chatName)} />
        </MediaContext.Provider>
        <div className="picture-tools pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/55 to-transparent px-4 pt-[max(12px,env(safe-area-inset-top))] pb-5">
          <DialogClose aria-label="Close" title="Close" className={cn(glass, 'pointer-events-auto')}>
            <X className="size-4" aria-hidden="true" />
          </DialogClose>
          <div className="flex min-w-0 flex-1 flex-col">
            <DialogTitle className="text-[14px] font-semibold text-white">
              <FileName name={picture.name} />
            </DialogTitle>
            <DialogDescription dir="auto" className="truncate text-start text-[12px] text-white/70">
              {pictureCaption(picture, index, pictures.length, chatName)}
            </DialogDescription>
          </div>
          <div className="pointer-events-auto flex items-center gap-2 max-[699.98px]:hidden">{actions}</div>
        </div>
        {/* On a phone you swipe; elsewhere the arrows are beside the picture. */}
        <div className="picture-tools pointer-events-none absolute inset-y-0 left-4 flex items-center max-[699.98px]:hidden">
          {index > 0 && (
            <button type="button" aria-label="Previous Picture" title="Previous Picture" onClick={() => step(-1)} className={cn(glass, 'pointer-events-auto')}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="picture-tools pointer-events-none absolute inset-y-0 right-4 flex items-center max-[699.98px]:hidden">
          {index < pictures.length - 1 && (
            <button type="button" aria-label="Next Picture" title="Next Picture" onClick={() => step(1)} className={cn(glass, 'pointer-events-auto')}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="picture-tools pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 pt-5 pb-[max(12px,env(safe-area-inset-bottom))] max-[699.98px]:bg-gradient-to-t max-[699.98px]:from-black/55 max-[699.98px]:to-transparent">
          {note && <span className="picture-note rounded-full bg-black/60 px-3.5 py-2 text-[13px] font-medium text-white ring-1 ring-white/20 backdrop-blur-md">{note}</span>}
          <div className="pointer-events-auto flex items-center gap-5 min-[700px]:hidden">{actions}</div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Puts the picture on the clipboard as itself, so it pastes as a picture. Browsers take PNG, so
 * another kind is drawn into one first; handed over as a promise, which Safari needs to keep the click.
 */
async function copyPicture(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
  const png = blob.type === 'image/png' ? Promise.resolve(blob) : asPNG(blob)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    return false
  }
}

async function asPNG(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('No PNG'))), 'image/png'))
}
