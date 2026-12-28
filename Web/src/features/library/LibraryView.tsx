/**
 * Port of UsualUI/Library/LibraryView.swift and LibraryItem+Name.swift: every file, image and link
 * from your chats and rooms, newest first under the day it was sent. Filter by kind and chat, search
 * by name, open or download each, and Show in Chat goes to its message. Built from what this
 * browser holds (`library.ts`), and says so when that isn't everything.
 *
 * Where the Mac opens a file in its app or Quick Look, a file opens here over the list, and a
 * picture full size with next and previous through the others listed.
 */
import { ArrowUpRight, Copy, Download, LibraryBig, LoaderCircle, MessageSquareText, Search, X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import type { MenuEntry } from '@/components/menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { loadFile } from '@/features/files/fileSource'
import { FileViewer } from '@/features/files/FileViewer'
import { saveFile } from '@/features/files/saveFile'
import { defaults, libraryGroups, librarySelection } from '@/features/library/libraryGroups'
import { LibraryOrder } from '@/features/library/LibraryOrder'
import { type LibraryItemProps, LibraryRow, LibraryTile } from '@/features/library/LibraryItems'
import type { ChatPicture } from '@/features/pictures/chatPictures'
import { type PictureShowing, PictureViewer } from '@/features/pictures/PictureViewer'
import { copyText } from '@/features/shell/chatLinks'
import { useShellNavigation } from '@/features/shell/navigation'
import type { ShellUI } from '@/features/shell/ShellContext'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { describeError } from '@/gateway/errors'
import { shownFileName } from '@/model/chat/pastedText'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryContents, type LibraryItem, type LibraryKind, libraryContents, libraryMatches, libraryRevision } from '@/model/library/library'
import { useModel } from '@/model/observable'
import './library.css'

/** From the sidebar's Apps, and its key, ⌃⇧⌘L (Ctrl+Alt+Shift+L elsewhere) where the Mac app has ⇧⌘L, which Safari takes for its sidebar. */
export function openLibrary(shell: ShellUI, gateway: GatewayModel) {
  shell.showDialog((close) => <LibraryView gateway={gateway} close={close} />)
}

type KindFilter = LibraryKind | 'all'

const kinds: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'image', label: 'Images' },
  { value: 'file', label: 'Files' },
  { value: 'link', label: 'Links' }
]

function LibraryView({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const navigation = useShellNavigation()
  const [kind, setKind] = useState<KindFilter>('all')
  const [chat, setChat] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState(defaults)
  const [problem, setProblem] = useState<string | null>(null)
  const [file, setFile] = useState<LibraryItem | null>(null)
  const [pictures, setPictures] = useState<PictureShowing | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const held = useLibrary(gateway)
  const searched = useDeferredValue(query)
  const contacts = gateway.sidebarContacts
  const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts])
  // Items in chats not listed, such as a hidden Bot's, aren't shown.
  const listed = useMemo(() => (held ? held.items.filter((item) => byId.has(item.contactId)) : []), [held, byId])
  const shown = useMemo(
    () => librarySelection(listed.filter((item) => (kind === 'all' || item.kind === kind) && (chat === 'all' || item.contactId === chat) && libraryMatches(item, searched)), options),
    [listed, kind, chat, searched, options]
  )
  const groups = useMemo(() => options.sort === 'Name' ? [{ title: 'Name', items: shown }] : libraryGroups(shown), [shown, options.sort])
  const chats = useMemo(() => {
    const ids = new Set(listed.map((item) => item.contactId))
    return contacts.filter((contact) => ids.has(contact.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  }, [listed, contacts])
  const note = held ? libraryNote(held, chat, byId) : null
  const isOnline = gateway.linkState.isOnline
  const source = useMemo<MediaSource>(() => ({ gatewayId: gateway.id, profile: null, sessionId: null, isDemo: gateway.isDemo, openFile: () => undefined, isOnline }), [gateway.id, gateway.isDemo, isOnline])

  const showInChat = (item: LibraryItem) => {
    close()
    navigation.openContact(item.contactId, { messageId: item.itemId })
  }
  const openPicture = (item: LibraryItem, from: HTMLElement | null) => {
    // Next and previous follow the order the user picked in the library.
    const items = shown.filter((other) => other.kind === 'image' && !other.isWeb)
    const start = items.indexOf(item)
    setPictures({
      pictures: items.map((other) => pictureOf(other, byId.get(other.contactId))),
      start: Math.max(0, start),
      chatName: byId.get(item.contactId)?.name ?? '',
      contactId: item.contactId,
      from,
      leaveTo: close
    })
  }
  const open = (item: LibraryItem, from: HTMLElement | null = null) => {
    setProblem(null)
    if (item.isWeb) window.open(item.address, '_blank', 'noopener,noreferrer')
    else if (item.kind === 'image') openPicture(item, from)
    else {
      opener.current = from?.closest('button') ?? (document.activeElement as HTMLElement | null)
      setFile(item)
    }
  }
  const closeFile = () => {
    setFile(null)
    // Once the list can be used again.
    requestAnimationFrame(() => opener.current?.isConnected && opener.current.focus({ preventScroll: true }))
  }
  const download = (item: LibraryItem) => {
    setProblem(null)
    announce(`Downloading ${item.title}`)
    loadFile({ gatewayId: gateway.id, file: { name: item.title, path: item.address }, profile: item.profile, sessionId: byId.get(item.contactId)?.chatId ?? null, isDemo: gateway.isDemo }).then(
      (blob) => saveFile(blob, item.title),
      (error: unknown) => setProblem(`Couldn’t download ${shownFileName(item.title)}. ${describeError(error)}`)
    )
  }
  const actions = (item: LibraryItem): MenuEntry[] => {
    const entries: MenuEntry[] =
      item.kind === 'link'
        ? [
            { kind: 'item', label: 'Open Link', icon: ArrowUpRight, onSelect: () => open(item) },
            { kind: 'item', label: 'Copy Link', icon: Copy, onSelect: () => void copyText(item.address).then((copied) => copied && announce('Link copied')) }
          ]
        : [{ kind: 'item', label: 'Open', icon: ArrowUpRight, onSelect: () => open(item) }]
    if (item.kind !== 'link' && !item.isWeb) entries.push({ kind: 'item', label: 'Download', icon: Download, onSelect: () => download(item) })
    entries.push({ kind: 'item', label: 'Show in Chat', icon: MessageSquareText, onSelect: () => showInChat(item) })
    return entries
  }
  const propsOf = (item: LibraryItem, contact: Contact): LibraryItemProps => ({ gateway, item, chat: contact, actions: actions(item), onOpen: (from) => open(item, from) })

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        // To Search with a keyboard at hand; on a phone that would raise its keyboard over the list.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const box = event.currentTarget as HTMLElement
          const search = window.matchMedia('(pointer: fine)').matches ? box.querySelector('input') : null
          ;(search ?? box).focus({ preventScroll: true })
        }}
        // A file open over the list closes first.
        onEscapeKeyDown={(event) => {
          if (!file) return
          event.preventDefault()
          closeFile()
        }}
        className="flex h-[min(680px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden bg-floating p-0 sm:max-w-[640px] max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none"
      >
        <div inert={file !== null} className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center gap-2 pt-3 pr-3 pb-2 pl-5 max-sm:pt-[max(12px,env(safe-area-inset-top))]">
            <DialogTitle className="flex-1 text-[17px] font-semibold text-ink">Library</DialogTitle>
            <DialogDescription className="sr-only">Files, images and links from your chats and rooms</DialogDescription>
            {options.period !== 'All dates' && (
              <button type="button" aria-label={`Clear date filter, ${options.period}`} onClick={() => setOptions({ ...options, period: 'All dates' })} className="flex min-h-8 items-center gap-1 rounded-full bg-selection px-2.5 text-[12px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
                {options.period} <X className="size-3" aria-hidden="true" />
              </button>
            )}
            <LibraryOrder value={options} change={setOptions} />
            <IconButton label="Close" icon={X} look="plain" size={36} onClick={close} />
          </header>
          <div className="flex flex-col gap-2.5 px-4 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-secondary-ink" aria-hidden="true" />
              <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search names and links" className="h-10 rounded-full pl-10 shadow-none" />
            </div>
            <div className="flex items-center gap-2 max-[420px]:flex-wrap">
              <ToggleGroup type="single" value={kind} onValueChange={(value) => value && setKind(value as KindFilter)} aria-label="Kind" size="sm" spacing={0.5}>
                {kinds.map(({ value, label }) => (
                  <ToggleGroupItem key={value} value={value} className="cursor-pointer rounded-full px-3 text-[13.5px] text-secondary-ink data-[state=on]:bg-selection data-[state=on]:text-ink pointer-coarse:h-10">
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="flex-1" />
              <Select value={chat} onValueChange={setChat}>
                <SelectTrigger size="sm" aria-label="Chat" className="max-w-[200px] min-w-0 cursor-pointer rounded-full border-transparent bg-transparent text-[13.5px] text-secondary-ink shadow-none hover:text-ink dark:bg-transparent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Chats</SelectItem>
                  {chats.map((contact) => (
                    <SelectItem key={contact.id} value={contact.id}>
                      {contact.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {!held ? (
              <div role="status" aria-label="Loading the library" className="flex justify-center py-10">
                <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
              </div>
            ) : shown.length === 0 ? (
              <Empty listed={listed.length > 0} searching={searched.trim() !== ''} query={searched} />
            ) : (
              groups.map((group) => (
                <section key={group.title} aria-label={group.title}>
                  <h3 className="sticky top-0 z-10 bg-floating px-3 pt-2 pb-1.5 text-[13px] font-medium text-secondary-ink">{group.title}</h3>
                  <ul aria-label={`${group.title}, ${kinds.find((other) => other.value === kind)?.label.toLowerCase()}`} className={kind === 'image' ? 'grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-1.5 px-2 pb-2' : 'flex flex-col pb-2'}>
                    {group.items.map((item) => {
                      const contact = byId.get(item.contactId)
                      if (!contact) return null
                      return kind === 'image' ? <LibraryTile key={item.id} {...propsOf(item, contact)} /> : <LibraryRow key={item.id} {...propsOf(item, contact)} />
                    })}
                  </ul>
                </section>
              ))
            )}
            {note && <p className="px-3 pt-2 text-[12.5px] text-secondary-ink">{note}</p>}
          </div>
          {problem && (
            <div role="alert" className="flex items-center gap-2 border-t border-border px-4 py-2 text-[12.5px] text-ink">
              <span className="flex-1 wrap-anywhere">{problem}</span>
              <IconButton label="Dismiss" icon={X} look="plain" size={28} onClick={() => setProblem(null)} />
            </div>
          )}
        </div>
        {file && (
          <div className="library-file absolute inset-0 z-20 overflow-hidden rounded-[inherit] bg-pane">
            <FileViewer gatewayId={gateway.id} file={{ name: file.title, path: file.address }} contactId={file.contactId} profile={file.profile} onClose={closeFile} />
          </div>
        )}
        {pictures && (
          <MediaContext.Provider value={source}>
            <PictureViewer showing={pictures} close={() => setPictures(null)} />
          </MediaContext.Provider>
        )}
      </DialogContent>
    </Dialog>
  )
}

function pictureOf(item: LibraryItem, chat: Contact | undefined): ChatPicture {
  return { id: item.id, path: item.address, name: item.title, profile: item.profile, author: item.author, date: item.date, itemId: item.itemId, contactId: item.contactId, chatName: chat?.name }
}

/**
 * The Library's contents, read again when the chats change: after a pause, as a reply changes them
 * many times a second. The first read doesn't wait. Chats and rooms don't tell the gateway when
 * they change, so each is followed here, and only a change of `libraryRevision` counts.
 */
function useLibrary(gateway: GatewayModel): LibraryContents | null {
  const [revision, setRevision] = useState(() => libraryRevision(gateway))
  const [held, setHeld] = useState<LibraryContents | null>(null)
  const built = held !== null
  useEffect(() => {
    const check = () => setRevision(libraryRevision(gateway))
    let stops: (() => void)[] = []
    const follow = () => {
      for (const stop of stops) stop()
      stops = [...gateway.threads.values(), ...gateway.rooms.values()].map((thread) => thread.subscribe(check))
    }
    follow()
    const stopGateway = gateway.subscribe(() => {
      follow()
      check()
    })
    return () => {
      stopGateway()
      for (const stop of stops) stop()
    }
  }, [gateway])
  useEffect(() => {
    const timer = setTimeout(() => setHeld(libraryContents(gateway)), built ? 400 : 0)
    return () => clearTimeout(timer)
    // `built` only decides the wait; a change of it alone needn't read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, revision])
  return held
}

/** What isn't here: everything older while offline, or the chats not loaded in full. */
function libraryNote(contents: LibraryContents, chat: string, names: Map<string, Contact>): string | null {
  if (contents.isOffline) return 'Not connected, so this shows only what’s in this browser. Older files and links come back when you’re online.'
  const partial = contents.partial.filter((id) => chat === 'all' || id === chat).flatMap((id) => names.get(id)?.name ?? [])
  if (partial.length === 0) return null
  const list = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(partial)
  return `Older messages in ${list} aren’t loaded in this browser yet, so their older files and links aren’t here.`
}

function Empty({ listed, searching, query }: { listed: boolean; searching: boolean; query: string }) {
  const [title, text] = !listed
    ? ['Nothing Here Yet', 'Files, images and links from your chats and rooms show here.']
    : searching
      ? [`No Results for “${query.trim()}”`, 'Check the spelling or try a new search.']
      : ['No Matches', 'Nothing here matches. Choose All or All Chats to see more.']
  return (
    <div role="status" className="flex flex-col items-center gap-1.5 px-8 py-14 text-center">
      <LibraryBig className="mb-1 size-7 text-secondary-ink" aria-hidden="true" />
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      <p className="text-[13px] text-secondary-ink">{text}</p>
    </div>
  )
}
