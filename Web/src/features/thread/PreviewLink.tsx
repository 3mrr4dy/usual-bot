/**
 * A link in a message's words: its site's icon before it, and a small card with what the page is
 * when you rest the pointer on it or reach it with the keyboard. Both come from our own server
 * (linkPreviews.ts) and follow Settings › General's link previews: off, it's a plain link.
 *
 * A finger only taps it open; touch and hold stays the message's menu. The icon is no part of the
 * words, so copying and quoting them give what was written.
 */
import { Globe, Lock } from 'lucide-react'
import { type FocusEvent, isValidElement, type PointerEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { isPrivateLink, type LinkPreviewInfo } from '@shared/linkPreview'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useInSight } from '@/features/thread/inSight'
import { demoPreview, keptIcon, keptPreview, loadIcon, loadPreview, shownAddress, siteOf } from '@/features/thread/linkPreviews'
import { useMediaSource } from '@/features/thread/mediaSource'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

/** The pointer passes over links on its way elsewhere: the page is asked for once it slows, and shown once it rests. */
const intentMs = 150
const openMs = 450
/** Long enough to cross to the card. */
const closeMs = 140

/** A web page's address in full, or `null` for a mail address and the like. */
function pageAddress(href: string | undefined): string | null {
  try {
    const url = new URL(href ?? '')
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** A link round a picture alone has no words to put an icon before. */
function hasWords(node: ReactNode): boolean {
  if (typeof node === 'string') return node.trim() !== ''
  if (typeof node === 'number') return true
  if (Array.isArray(node)) return node.some(hasWords)
  return isValidElement<{ children?: ReactNode }>(node) && hasWords(node.props.children)
}

/** The page a link's icon and card are for: only in a conversation, which says whether it's the demo's. */
function useMarkedPage(href: string | undefined, children: ReactNode): { page: string; isDemo: boolean } | null {
  const media = useMediaSource()
  const page = pageAddress(href)
  return media && page && hasWords(children) ? { page, isDemo: media.isDemo } : null
}

/** `marked` with link previews on, else `plain`. */
function WithPreviews({ marked, plain }: { marked: ReactNode; plain: ReactNode }) {
  return useChatPreferences().showsLinkPreviews ? marked : plain
}

interface LinkProps {
  href?: string
  dir?: string
  className?: string
  children?: ReactNode
}

export function PreviewLink({ href, dir, className, children }: LinkProps) {
  const found = useMarkedPage(href, children)
  const plain = (
    <a href={href} dir={dir} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
  if (!found) return plain
  const marked = (
    <MarkedLink key={found.page} {...found} dir={dir} className={className}>
      {children}
    </MarkedLink>
  )
  return <WithPreviews marked={marked} plain={plain} />
}

/** A link in a reply still being written: words, with the room its icon will take. */
export function UnfinishedLink({ href, dir, children }: LinkProps) {
  const found = useMarkedPage(href, children)
  const plain = <span dir={dir}>{children}</span>
  if (!found) return plain
  const marked = (
    <span dir={dir} className="marked-link">
      <LinkMark icon={null} />
      {children}
    </span>
  )
  return <WithPreviews marked={marked} plain={plain} />
}

function LinkMark({ icon }: { icon: string | null }) {
  /** One the browser couldn't draw. */
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span className="link-mark" aria-hidden="true">
      {icon && icon !== broken ? <img src={icon} alt="" draggable={false} onError={() => setBroken(icon)} /> : <Globe />}
    </span>
  )
}

/** The page's own card under the message is on screen, with the same title and icon. */
function hasCardInView(link: Element, page: string): boolean {
  const cards = link.closest('.message-row')?.querySelectorAll<HTMLAnchorElement>('a.media-card') ?? []
  return [...cards].some((card) => {
    const { top, bottom } = card.getBoundingClientRect()
    return card.href === page && bottom > 0 && top < window.innerHeight
  })
}

function MarkedLink({ page, isDemo, dir, className, children }: LinkProps & { page: string; isDemo: boolean }) {
  const id = useId()
  const link = useRef<HTMLAnchorElement>(null)
  const [icon, setIcon] = useState(() => (isDemo ? null : keptIcon(page)))
  const inSight = useInSight(link)
  useEffect(() => {
    if (isDemo || icon || !inSight) return
    let current = true
    void loadIcon(page).then((loaded) => {
      if (current && loaded) setIcon(loaded)
    })
    return () => {
      current = false
    }
  }, [page, isDemo, icon, inSight])

  const [open, setOpen] = useState(false)
  /** Kept after its first opening, to fade as it closes. */
  const [opened, setOpened] = useState(false)
  /** Which line of a link that wraps the card hangs on. */
  const line = useRef(0)
  const anchor = useRef({
    getBoundingClientRect: () => {
      const element = link.current
      if (!element) return new DOMRect()
      return element.getClientRects()[line.current] ?? element.getBoundingClientRect()
    }
  })
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  /** Goes up with each visit, so an answer for the last one opens nothing. */
  const visit = useRef(0)
  const stop = useCallback(() => {
    visit.current += 1
    timers.current.forEach(clearTimeout)
    timers.current = []
  }, [])
  const close = useCallback(() => {
    stop()
    setOpen(false)
  }, [stop])
  useEffect(() => stop, [stop])
  // It would trail behind the words, or hang where they were.
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', close, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', close, { capture: true })
  }, [open, close])

  const later = (ms: number, action: () => void) => void timers.current.push(setTimeout(action, ms))
  const begin = () => {
    stop()
    if (open) return
    const now = visit.current
    if (!isDemo) later(intentMs, () => void loadPreview(page))
    later(openMs, () => {
      // Words picked are for Quote and Copy.
      if (!link.current || !(window.getSelection()?.isCollapsed ?? true)) return
      const show = () => {
        setOpened(true)
        setOpen(true)
      }
      if (!hasCardInView(link.current, page)) return show()
      // Beside its own card, only for what that doesn't say.
      void Promise.resolve(isDemo ? demoPreview(page) : loadPreview(page)).then((preview) => {
        if (visit.current === now && preview?.description) show()
      })
    })
  }
  const leave = () => {
    stop()
    later(closeMs, () => setOpen(false))
  }

  return (
    <>
      <a
        ref={link}
        href={page}
        dir={dir}
        target="_blank"
        rel="noopener noreferrer"
        aria-describedby={open ? id : undefined}
        onPointerEnter={(event: PointerEvent) => {
          // A button held down is a drag across the words.
          if (event.pointerType === 'touch' || event.buttons !== 0) return
          if (!open) line.current = Math.max(0, [...event.currentTarget.getClientRects()].findIndex((rect) => event.clientY >= rect.top && event.clientY <= rect.bottom && event.clientX >= rect.left && event.clientX <= rect.right))
          begin()
        }}
        onPointerLeave={(event: PointerEvent) => event.pointerType !== 'touch' && leave()}
        onPointerDown={close}
        onFocus={(event: FocusEvent) => {
          if (!event.currentTarget.matches(':focus-visible')) return
          line.current = 0
          begin()
        }}
        onBlur={close}
        className={cn('marked-link', className)}
      >
        <LinkMark icon={icon} />
        {children}
      </a>
      {opened && (
        <Popover open={open} onOpenChange={(next) => !next && close()}>
          <PopoverAnchor virtualRef={anchor} />
          <PopoverContent
            id={id}
            role="tooltip"
            side="top"
            align="start"
            dir="ltr"
            className="w-[300px] p-3 text-left select-none"
            // The focus stays on the link.
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onPointerEnter={stop}
            onPointerLeave={leave}
          >
            <PageCard page={page} icon={icon} isDemo={isDemo} />
          </PopoverContent>
        </Popover>
      )}
    </>
  )
}

function PageCard({ page, icon, isDemo }: { page: string; icon: string | null; isDemo: boolean }) {
  const isPrivate = isPrivateLink(page)
  const [preview, setPreview] = useState<LinkPreviewInfo | null>(() => (isDemo ? demoPreview(page) : keptPreview(page)))
  const [loading, setLoading] = useState(!isDemo && !isPrivate && preview === null)
  // Opened before the answer, it has the room for a full one: a card that grew would leave its place.
  const [waited] = useState(loading)
  useEffect(() => {
    if (!loading) return
    let current = true
    void loadPreview(page).then((loaded) => {
      if (!current) return
      setPreview(loaded)
      setLoading(false)
    })
    return () => {
      current = false
    }
  }, [page, loading])

  const title = preview?.title ?? null
  const description = preview?.description ?? null
  return (
    <div className={cn('flex flex-col text-[13px] leading-[18px]', waited && 'min-h-[106px]')}>
      <span className="flex h-5 min-w-0 items-center gap-1.5 text-secondary-ink">
        <span className="relative size-4 shrink-0 text-[15px]">
          <LinkMark icon={preview?.icon ?? icon} />
        </span>
        <span className="truncate">{siteOf(page)}</span>
      </span>
      {title !== null && (
        <span dir={textDirection(title)} className="mt-1.5 line-clamp-2 text-start text-[14px] leading-5 font-medium [overflow-wrap:anywhere] text-ink">
          {title}
        </span>
      )}
      {loading ? (
        <span aria-hidden="true" className="mt-2.5 flex flex-col gap-2">
          <span className="h-3 w-4/5 rounded-full bg-ink/8" />
          <span className="h-2.5 w-full rounded-full bg-ink/6" />
          <span className="h-2.5 w-3/5 rounded-full bg-ink/6" />
        </span>
      ) : description !== null ? (
        <span dir={textDirection(description)} className="mt-1 line-clamp-2 text-start [overflow-wrap:anywhere] text-secondary-ink">
          {description}
        </span>
      ) : (
        <span className="mt-1 line-clamp-2 [overflow-wrap:anywhere] text-secondary-ink">{shownAddress(page)}</span>
      )}
      {isPrivate && (
        <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-secondary-ink">
          <Lock className="size-3 shrink-0" aria-hidden="true" /> Looks private, so its page wasn’t read
        </span>
      )}
    </div>
  )
}
