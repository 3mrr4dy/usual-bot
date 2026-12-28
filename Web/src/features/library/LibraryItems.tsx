/**
 * Port of UsualUI/Library/LibraryRow.swift: one thing in the Library, as a row, or a picture among
 * pictures as a tile. A picture on the web shows as an icon: a thumbnail would fetch from a site
 * the message names. The gateway's are fetched only as they come into sight.
 */
import { Ellipsis, Image as ImageIcon, Link as LinkIcon } from 'lucide-react'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FileName } from '@/features/files/FileName'
import { fileLook } from '@/features/files/fileLook'
import { stamp } from '@/features/sidebar/speech'
import { useInSight } from '@/features/thread/inSight'
import { MediaContext, type MediaSource, useGatewayFile } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'
import { textDirection } from '@/lib/bidi'
import { shownFileName } from '@/model/chat/pastedText'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryItem, libraryHost } from '@/model/library/library'

export interface LibraryItemProps {
  gateway: GatewayModel
  item: LibraryItem
  chat: Contact
  actions: MenuEntry[]
  /** `from`: what was clicked, for a picture to grow out of. */
  onOpen: (from: HTMLElement) => void
}

const focus = 'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** Its picture or icon, its name, and where and when it was sent. Click opens it; right-click or ⋯ has the rest. */
export function LibraryRow({ gateway, item, chat, actions, onOpen }: LibraryItemProps) {
  const detail = rowDetail(item, chat)
  const kindWord = item.kind === 'image' ? 'Image' : item.kind === 'file' ? 'File' : 'Link'
  const title = item.kind === 'link' ? item.title : shownFileName(item.title)
  return (
    <WithMenu actions={actions}>
      <li className="group/row relative flex items-center rounded-[12px] hover:bg-selection has-data-[state=open]:bg-selection">
        <button
          type="button"
          data-picture={item.kind === 'image' && !item.isWeb ? item.address : undefined}
          onClick={(event) => onOpen(event.currentTarget.querySelector<HTMLElement>('.library-thumb') ?? event.currentTarget)}
          aria-label={`${kindWord}, ${title}, ${detail}`}
          className={cn('flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[inherit] py-2 pr-11 pl-2 text-left', focus)}
        >
          <Thumbnail gateway={gateway} item={item} />
          <span className="flex min-w-0 flex-1 flex-col">
            {item.kind === 'link' ? (
              <span dir={textDirection(title) === 'rtl' ? 'rtl' : 'ltr'} className="truncate text-left text-[14px] leading-5 font-medium text-ink">
                {title.replace(/^https?:\/\/(www\.)?/, '')}
              </span>
            ) : (
              <FileName name={title} className="text-[14px] leading-5 font-medium text-ink" />
            )}
            <span className="truncate text-[12.5px] leading-[18px] text-secondary-ink">
              <bdi>{detail}</bdi>
            </span>
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`More for ${title}`}
              className={cn(
                'absolute right-1.5 inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-secondary-ink transition-opacity duration-100 after:absolute after:-inset-1.5 hover:bg-ink/8 hover:text-ink focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100',
                focus
              )}
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44 bg-floating shadow-float">
            <DropdownMenuEntries entries={actions} />
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    </WithMenu>
  )
}

/** A picture among pictures: only itself, its name for a screen reader and on hover. */
export function LibraryTile({ gateway, item, chat, actions, onOpen }: LibraryItemProps) {
  const label = `Image, ${item.title}, ${rowDetail(item, chat)}`
  return (
    <WithMenu actions={actions}>
      <li className="min-w-0">
        <button
          type="button"
          data-picture={item.isWeb ? undefined : item.address}
          onClick={(event) => onOpen(event.currentTarget)}
          aria-label={label}
          title={item.title}
          className={cn('group/tile block aspect-square w-full cursor-zoom-in overflow-hidden rounded-[10px] transition-[scale] duration-150 active:scale-[0.98] motion-reduce:transition-none', focus)}
        >
          <Thumbnail gateway={gateway} item={item} fills />
        </button>
      </li>
    </WithMenu>
  )
}

function WithMenu({ actions, children }: { actions: MenuEntry[]; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44 bg-floating shadow-float">
        <ContextMenuEntries entries={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** "docs.example.com · Atlas · Yesterday", or "Launch crew · Scribe · 10:42". */
function rowDetail(item: LibraryItem, chat: Contact): string {
  const parts: string[] = []
  const host = libraryHost(item)
  if (host && item.title !== item.address) parts.push(host)
  parts.push(chat.name)
  // Who sent it, where the chat's name doesn't say: you, or a room's member.
  if (item.author.kind === 'you') parts.push('You')
  else if (item.author.kind === 'member') parts.push(item.author.name)
  if (item.date !== null) parts.push(stamp(item.date))
  return parts.join(' · ')
}

/** A small picture of an image on the gateway, or an icon for what it is. */
function Thumbnail({ gateway, item, fills = false }: { gateway: GatewayModel; item: LibraryItem; fills?: boolean }) {
  const isOnline = gateway.linkState.isOnline
  const source = useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile: item.profile, sessionId: null, isDemo: gateway.isDemo, openFile: () => undefined, isOnline }),
    [gateway.id, gateway.isDemo, isOnline, item.profile]
  )
  return (
    <span aria-hidden="true" className={cn('library-thumb relative flex shrink-0 items-center justify-center overflow-hidden bg-ink/6', fills ? 'size-full' : 'size-10 rounded-[10px]')}>
      {item.kind === 'image' && !item.isWeb ? (
        <MediaContext.Provider value={source}>
          <Picture path={item.address} fallback={<KindIcon item={item} />} />
        </MediaContext.Provider>
      ) : (
        <KindIcon item={item} />
      )}
    </span>
  )
}

function Picture({ path, fallback }: { path: string; fallback: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null)
  const inSight = useInSight(box)
  const [seen, setSeen] = useState(false)
  if (inSight && !seen) setSeen(true)
  const { phase } = useGatewayFile(path, seen)
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  const [drawn, setDrawn] = useState(false)
  const shows = phase.kind === 'ready' && phase.url !== brokenURL
  return (
    <span ref={box} className="flex size-full items-center justify-center">
      {shows ? (
        <img src={phase.url} alt="" onLoad={() => setDrawn(true)} onError={() => setBrokenURL(phase.url)} className={cn('size-full object-cover', !phase.wasKept && 'transition-opacity duration-150', !drawn && 'opacity-0')} />
      ) : phase.kind === 'loading' || phase.kind === 'idle' ? null : (
        fallback
      )}
    </span>
  )
}

function KindIcon({ item }: { item: LibraryItem }) {
  if (item.kind === 'link') return <LinkIcon className="size-[18px] text-secondary-ink" strokeWidth={1.75} />
  if (item.kind === 'image') return <ImageIcon className="size-[18px] text-secondary-ink" strokeWidth={1.75} />
  const { Icon, tone } = fileLook(item.title)
  return <Icon className={cn('size-5', tone)} strokeWidth={1.75} />
}
