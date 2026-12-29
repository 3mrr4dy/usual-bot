/** Open sessions as tabs: a strip over the conversation on a wide page, and a count that opens their list on a phone. */
import { ChevronDown, Plus, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { WorkspaceRow } from '@/model/chat/workspace'
import './session.css'

interface TabsProps {
  rows: WorkspaceRow[]
  current: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
}

const nameOf = (row: WorkspaceRow) => row.title.trim() || 'Untitled session'
const profileName = (row: WorkspaceRow) => row.profileLabel?.trim() || (row.profile === 'default' ? 'Default' : row.profile)

/** The profile, only beside a title that another open tab on another profile has too. */
function profileHint(row: WorkspaceRow, rows: WorkspaceRow[]) {
  return rows.some((other) => other.profile !== row.profile && nameOf(other) === nameOf(row)) ? profileName(row) : undefined
}

/** What tells a tab apart in words. Two of one profile with the same title differ by when they were used. */
function detailOf(row: WorkspaceRow, rows: WorkspaceRow[]) {
  const twin = rows.some((other) => other.id !== row.id && other.profile === row.profile && nameOf(other) === nameOf(row))
  return [
    (row.profile !== 'default' || profileHint(row, rows)) && `Profile: ${profileName(row)}`,
    twin && row.updatedAt > 0 && `Last active ${new Date(row.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
  ].filter(Boolean).join('. ')
}
const stateOf = (row: WorkspaceRow, rows: WorkspaceRow[]) => [row.running && 'Working', row.draft && 'Unsent draft', detailOf(row, rows)].filter(Boolean).join('. ') || undefined
const tipOf = (row: WorkspaceRow, rows: WorkspaceRow[]) => [nameOf(row), detailOf(row, rows)].filter(Boolean).join(' · ')
const closeLabel = (row: WorkspaceRow, rows: WorkspaceRow[]) => ['Close tab: ' + nameOf(row), profileHint(row, rows)].filter(Boolean).join(' · ')

function Dot({ row, active }: { row: WorkspaceRow; active: boolean }) {
  if (row.running) return <span aria-hidden="true" className="session-working size-[7px] shrink-0 rounded-full bg-online" />
  // The open session's own box already shows its draft.
  return row.draft && !active ? <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-ink/35" /> : null
}

/** No tab gets narrower than this; past it the strip scrolls and a menu lists them all. */
const narrowest = 116

export function SessionTabStrip({ rows, current, blank, onSelect, onClose, onNew, onCloseBlank }: TabsProps & { blank: boolean; onCloseBlank: () => void }) {
  const strip = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const count = rows.length + (blank ? 1 : 0)
  const crowded = width > 0 && count * narrowest > width - 84
  useEffect(() => {
    const element = strip.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const sizes = new ResizeObserver(() => setWidth(element.clientWidth))
    sizes.observe(element)
    return () => sizes.disconnect()
  }, [])
  // Scrolls the strip alone, whichever way it reads.
  useLayoutEffect(() => {
    const box = scroller.current
    const tab = box?.querySelector('[aria-current]')?.parentElement
    if (!box || !tab) return
    const at = tab.getBoundingClientRect()
    const view = box.getBoundingClientRect()
    if (at.left < view.left) box.scrollLeft -= view.left - at.left
    else if (at.right > view.right) box.scrollLeft += at.right - view.right
  }, [current, blank, count, crowded])

  /** The focused tab goes with its close: the one now open takes the focus, or the message box once there's no strip. */
  const close = (id: string | null) => {
    const held = !!strip.current?.contains(document.activeElement)
    if (id === null) onCloseBlank()
    else onClose(id)
    if (held) requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const next = strip.current?.querySelector<HTMLElement>('[aria-current]') ?? document.querySelector<HTMLElement>('main [data-typing-target]')
      next?.focus({ preventScroll: true })
    })
  }
  const walk = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const tabs = [...(scroller.current?.querySelectorAll<HTMLButtonElement>('[data-session-tab]') ?? [])]
    const at = tabs.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      close(tabs[at].dataset.sessionTab || null)
      return
    }
    const ahead = getComputedStyle(event.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? at + (event.key === ahead ? 1 : -1) : null
    if (next === null) return
    event.preventDefault()
    tabs[(next + tabs.length) % tabs.length].focus()
  }

  const tab = (id: string | null, title: string, row?: WorkspaceRow) => {
    const active = id === current
    // Tab stops at the open one; the arrows reach the rest.
    const hint = row && profileHint(row, rows)
    const stop = active || (current === null && !blank && row === rows[0])
    return (
      <div
        key={id ?? 'new'}
        className={cn('session-tab group/tab relative flex h-8 min-w-[116px] max-w-[220px] flex-[0_1_auto] items-center rounded-[10px] motion-safe:transition-colors motion-safe:duration-150 pointer-coarse:h-11', active ? 'bg-selection text-ink' : 'text-secondary-ink hover:bg-ink/5 hover:text-ink')}
        // The wheel button closes a tab, as in a browser; held down it would start scrolling.
        onMouseDown={(event) => { if (event.button === 1) event.preventDefault() }}
        onAuxClick={(event) => {
          if (event.button !== 1) return
          event.preventDefault()
          close(id)
        }}
      >
        <button
          type="button"
          data-session-tab={id ?? ''}
          tabIndex={stop ? 0 : -1}
          aria-current={active ? 'page' : undefined}
          aria-keyshortcuts="Delete"
          aria-description={row && stateOf(row, rows)}
          title={row ? tipOf(row, rows) : title}
          onClick={() => { if (id !== null) onSelect(id) }}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[10px] ps-3 pe-8 text-start text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:pe-11"
        >
          {row && <Dot row={row} active={active} />}
          <span dir={textDirection(title)} className="min-w-0 truncate">{title}</span>
          {hint && <bdi className="max-w-[45%] shrink-0 truncate text-[11px] text-secondary-ink">{hint}</bdi>}
        </button>
        <button
          type="button"
          tabIndex={active ? 0 : -1}
          aria-label={row ? closeLabel(row, rows) : `Close tab: ${title}`}
          onClick={() => close(id)}
          className={cn('absolute end-1 grid size-6 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/8 hover:text-ink focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-opacity motion-safe:duration-150 pointer-coarse:end-0 pointer-coarse:size-11', !active && 'pointer-fine:opacity-0 group-hover/tab:opacity-100 group-focus-within/tab:opacity-100')}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <nav ref={strip} aria-label="Session tabs" onKeyDown={walk} className="session-fade flex h-11 shrink-0 items-center gap-1 border-b border-border bg-pane px-2 text-ink pointer-coarse:h-[52px]">
      <div ref={scroller} className="session-tabs flex min-w-0 flex-initial items-center gap-1 overflow-x-auto overscroll-x-contain">
        {rows.map((row) => tab(row.id, nameOf(row), row))}
        {blank && tab(null, 'New tab')}
      </div>
      {!blank && <IconButton look="plain" size={30} label="New tab" icon={Plus} onClick={onNew} className="pointer-coarse:size-11!" />}
      {crowded && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton look="plain" size={30} label="All tabs" icon={ChevronDown} className="ms-auto pointer-coarse:size-11!" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[60vh] w-72 overflow-y-auto">
            <DropdownMenuRadioGroup value={current ?? ''} onValueChange={onSelect}>
              {rows.map((row) => (
                <DropdownMenuRadioItem key={row.id} value={row.id} title={tipOf(row, rows)} aria-description={stateOf(row, rows)}>
                  <span dir={textDirection(nameOf(row))} className="min-w-0 flex-1 truncate">{nameOf(row)}</span>
                  {profileHint(row, rows) && <bdi className="max-w-[40%] shrink-0 truncate text-[12px] text-secondary-ink">{profileHint(row, rows)}</bdi>}
                  <Dot row={row} active={row.id === current} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  )
}

/** A phone has no room for a strip: the number of open sessions, and their list from the bottom. */
export function SessionTabCount({ rows, current, onSelect, onClose, onNew }: TabsProps) {
  const [open, setOpen] = useState(false)
  const working = rows.some((row) => row.running && row.id !== current)
  return (
    <>
      <button type="button" aria-label={`Open tabs: ${rows.length}`} aria-haspopup="dialog" aria-expanded={open} aria-description={working ? 'Another session is working' : undefined} onClick={() => setOpen(true)}
        className="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <span className="grid h-[22px] min-w-[22px] place-items-center rounded-[7px] border-[1.5px] border-current px-1 text-[12px] leading-none font-semibold tabular-nums">{rows.length}</span>
        {working && <span aria-hidden="true" className="session-working absolute end-2 top-2 size-2 rounded-full bg-online ring-2 ring-pane" />}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[75dvh] gap-0 rounded-t-[18px] bg-floating p-0 pb-[max(12px,env(safe-area-inset-bottom))]">
          <SheetHeader>
            <SheetTitle>Open tabs</SheetTitle>
            <SheetDescription className="sr-only">Closing a tab keeps the session and its draft.</SheetDescription>
          </SheetHeader>
          <ul className="min-h-0 flex-1 overflow-y-auto px-2">
            {rows.map((row) => (
              <li key={row.id} className={cn('flex items-center rounded-[13px]', row.id === current && 'bg-selection')}>
                <button type="button" aria-current={row.id === current ? 'page' : undefined} title={tipOf(row, rows)} aria-description={stateOf(row, rows)} onClick={() => { setOpen(false); onSelect(row.id) }}
                  className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[13px] ps-3 text-start text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Dot row={row} active={row.id === current} />
                  <span dir={textDirection(nameOf(row))} className="min-w-0 truncate">{nameOf(row)}</span>
                  {profileHint(row, rows) && <bdi className="max-w-[40%] shrink-0 truncate text-[13px] text-secondary-ink">{profileHint(row, rows)}</bdi>}
                </button>
                <IconButton look="plain" size={44} label={closeLabel(row, rows)} icon={X} onClick={() => onClose(row.id)} />
              </li>
            ))}
          </ul>
          <div className="px-4 pt-3"><Button type="button" variant="secondary" className="h-11 w-full" onClick={() => { setOpen(false); onNew() }}>New tab</Button></div>
        </SheetContent>
      </Sheet>
    </>
  )
}
