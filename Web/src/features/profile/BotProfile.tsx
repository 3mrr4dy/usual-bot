/**
 * Port of UsualUI/Profile/ProfilePanel.swift and ProfilePhone.swift: a Bot's card. Its first page
 * (`Overview`) says who it is, with a row for each of its pages; a row pushes its page in over it,
 * and Back, Esc, ⌘[ or a phone's swipe slides it away again with the first page where you left it.
 *
 * The page in view is the profile's address (`/profile/<page>`) when the shell passes `page` and
 * `onPageChange`, so a reload lands on it; without them it's kept here.
 */
import { ChevronLeft, Settings } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useGateway } from '@/model/react'
import { AppsPage } from '@/features/apps/AppsPage'
import '@/features/memory/MemoryPage'
import { BotEditorHost } from '@/features/profile/BotEditing'
import { EditPage } from '@/features/profile/EditPage'
import { profilePageExtensions } from '@/features/profile/extensions'
import { InstructionsPage } from '@/features/profile/InstructionsPage'
import { MachinePage } from '@/features/profile/MachinePage'
import { Overview } from '@/features/profile/Overview'
import { type ProfilePage, pageTitles } from '@/features/profile/ProfileRows'
import { SettingsPage } from '@/features/profile/SettingsPage'
import { SkillsPage } from '@/features/profile/SkillsPage'
import { RoutinesPage } from '@/features/routines/RoutinesPage'
import { pushSlide, useSlide } from '@/features/shell/slide'
import { SwipeBackEdge } from '@/features/shell/SwipeBackEdge'
import '@/features/profile/profile.css'

export interface BotProfileProps {
  gatewayId: string
  contactId: string
  layout: 'panel' | 'page'
  /** The phone's Back. In a panel the shell draws the close button, at the top right. */
  onClose?: () => void
  /** The page in view, `''` for the Bot itself: the address's `/profile/<page>`. */
  page?: string
  onPageChange?: (page: string) => void
  /** The Bot was hidden or deleted: close what showed it. Absent, `onClose` is called. */
  onRemoved?: (contactId: string) => void
}

export function BotProfile(props: BotProfileProps) {
  const gateway = useGateway(props.gatewayId)
  const contact = gateway?.contacts.find((item) => item.id === props.contactId && item.kind === 'agent') ?? null
  if (!gateway || !contact) {
    return (
      <div className="flex h-full flex-col">
        {props.layout === 'page' && props.onClose && (
          <div className="flex h-[60px] shrink-0 items-center px-3">
            <IconButton label="Back" icon={ChevronLeft} size={44} onClick={props.onClose} />
          </div>
        )}
        <p className="m-auto p-6 text-center text-[13.5px] text-secondary-ink">{gateway ? 'This Bot isn’t on the gateway any more, or it’s hidden.' : 'This gateway isn’t the one in use.'}</p>
      </div>
    )
  }
  // Per Bot, so nothing open for one can carry over to the next.
  return <Profile key={contact.id} {...props} gateway={gateway} contact={contact} />
}

function Profile({ gateway, contact, layout, onClose, page: shownPage, onPageChange, onRemoved }: BotProfileProps & { gateway: GatewayModel; contact: Contact }) {
  const features = profileFeatures(gateway)
  const routines = features.routines(contact)
  const skills = features.skills(contact)
  const apps = features.apps(contact)
  const connectors = features.connectors(contact)
  const [ownPage, setOwnPage] = useState('')
  const page = shownPage ?? ownPage
  const open = (next: ProfilePage) => (onPageChange ? onPageChange(next) : setOwnPage(next))
  const online = gateway.linkState.kind === 'online'
  const removed = () => (onRemoved ? onRemoved(contact.id) : onClose?.())
  const phone = layout === 'page'

  // The rows' counts; each page reloads its own when opened.
  useEffect(() => {
    if (!online) return
    void routines.refresh()
    void skills.refresh()
    void apps.refresh()
    for (const extension of profilePageExtensions()) extension.load?.({ gateway, contact })
    // Once per Bot and each time the gateway comes back, not on every change to the Bot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routines, skills, apps, online])

  const titleOf = (id: string) => pageTitles[id] ?? profilePageExtensions().find((item) => item.id === id)?.title ?? null
  // An address for a page this profile doesn't have shows the Bot itself.
  const current = page && titleOf(page) !== null ? page : null
  // Chat memory opens from the settings, so it goes back there.
  const back = () => open(current === 'context' ? 'settings' : '')
  const slide = useSlide(current, pushSlide, { slidesBetween: false, onBack: back })
  const { page: layer, under } = slide
  const body = (id: string): ReactNode => {
    switch (id) {
      case 'edit':
        return <EditPage gateway={gateway} contact={contact} />
      case 'settings':
        return <SettingsPage gateway={gateway} contact={contact} layout={layout} open={open} />
      case 'instructions':
        return <InstructionsPage gateway={gateway} contact={contact} />
      case 'routines':
        return <RoutinesPage list={routines} agentName={contact.name} online={online} />
      case 'skills':
        return <SkillsPage list={skills} agentName={contact.name} online={online} />
      case 'apps':
        return <AppsPage list={apps} connectors={connectors} agentName={contact.name} online={online} />
      case 'machine':
        return <MachinePage gateway={gateway} contact={contact} skills={skills} />
      default:
        return profilePageExtensions()
          .find((item) => item.id === id)
          ?.render({ gateway, contact })
    }
  }

  // The keyboard goes with you into a page, and comes back to the row that opened it.
  const root = useRef<HTMLDivElement>(null)
  const was = useRef(current)
  useLayoutEffect(() => {
    const before = was.current
    was.current = current
    if (before === current) return
    const focused = document.activeElement
    if (focused && focused !== document.body && !root.current?.contains(focused)) return
    const row = current === null ? under.current?.querySelector<HTMLElement>(`[data-page="${before}"]`) : null
    ;(current === null ? (row ?? under.current) : layer.current)?.focus({ preventScroll: true })
  }, [current, layer, under])

  // The bar says the Bot's name once the page's own has scrolled under it.
  const name = useRef<HTMLHeadingElement>(null)
  const [nameGone, setNameGone] = useState(false)
  const height = phone ? 60 : 54
  const backTo = slide.shown === 'context' ? 'Back to Settings' : phone ? `Back to ${contact.name}’s Profile` : `Back to ${contact.name}`
  const gear = <IconButton label="Bot Settings" icon={Settings} size={phone ? 44 : 36} data-page="settings" onClick={() => open('settings')} />

  return (
    <div
      ref={root}
      className="relative h-full min-h-0 flex-1 overflow-clip bg-pane"
      style={{ '--profile-page': 'var(--pane)' } as React.CSSProperties}
      onKeyDown={(event) => {
        // Esc and ⌘[ go back to the Bot from a page, as on the Mac.
        if (current === null || event.defaultPrevented || event.nativeEvent.isComposing) return
        if (event.key === 'Escape' || (event.key === '[' && (event.metaKey || event.ctrlKey))) {
          event.preventDefault()
          back()
        }
      }}
    >
      <BotEditorHost />
      <div ref={under} tabIndex={-1} inert={current !== null} aria-hidden={current !== null || undefined} className={cn('absolute inset-0 outline-none', slide.covers && 'invisible')}>
        <Page
          height={height}
          top={phone ? height : 18}
          leading={phone ? onClose && <IconButton label={`Back to ${contact.name}`} icon={ChevronLeft} size={44} onClick={onClose} /> : gear}
          trailing={phone && gear}
          title={
            <span aria-hidden="true" dir="auto" data-shown={nameGone || undefined} className="profile-bar-title truncate text-[15px] font-medium text-ink">
              {contact.name}
            </span>
          }
          onScroll={(top) => {
            const heading = name.current
            if (heading) setNameGone(heading.offsetTop + heading.offsetHeight - top < height - 12)
          }}
        >
          <Overview gateway={gateway} contact={contact} layout={layout} open={open} lists={{ routines, skills, apps }} removed={removed} nameRef={name} />
        </Page>
      </div>
      {slide.shown !== null && (
        <div ref={layer} tabIndex={-1} inert={slide.leaving} aria-hidden={slide.leaving || undefined} className="pushed-page absolute inset-0 bg-pane outline-none">
          <Page
            key={slide.shown}
            height={height}
            top={height}
            leading={
              <IconButton
                label={backTo}
                tip={phone ? undefined : `${backTo} (⌘[)`}
                icon={ChevronLeft}
                size={phone ? 44 : 36}
                onClick={back}
              />
            }
            title={<h2 className="truncate text-[15px] font-medium text-ink">{titleOf(slide.shown)}</h2>}
          >
            {body(slide.shown)}
          </Page>
          {phone && <SwipeBackEdge swipe={slide.swipe} />}
        </div>
      )}
    </div>
  )
}

/** A page that scrolls under its bar. In a panel the shell's close button sits at the bar's right end. */
function Page({
  height,
  top,
  leading,
  trailing,
  title,
  onScroll,
  children
}: {
  height: number
  /** Where its content starts. */
  top: number
  leading?: ReactNode
  trailing?: ReactNode
  title: ReactNode
  onScroll?: (top: number) => void
  children: ReactNode
}) {
  const [scrolled, setScrolled] = useState(false)
  const side = height - 16
  return (
    <>
      <div
        data-scrolled={scrolled || undefined}
        className="profile-bar pointer-events-none absolute inset-x-0 top-0 z-[2] grid items-center gap-2 px-2"
        style={{ height, gridTemplateColumns: `${side}px minmax(0, 1fr) ${side}px` }}
      >
        <span className="pointer-events-auto flex empty:pointer-events-none">{leading}</span>
        <span className="flex min-w-0 justify-center">{title}</span>
        <span className="pointer-events-auto flex justify-end empty:pointer-events-none">{trailing}</span>
      </div>
      <div
        className="thin-scroll relative h-full overflow-y-auto overscroll-contain"
        style={{ paddingTop: top, scrollPaddingTop: height }}
        onScroll={(event) => {
          if (event.target !== event.currentTarget) return
          setScrolled(event.currentTarget.scrollTop > 2)
          onScroll?.(event.currentTarget.scrollTop)
        }}
      >
        {children}
      </div>
    </>
  )
}
