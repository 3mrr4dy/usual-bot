/**
 * The profile's first page: the Bot's face, large, its name and what it's doing, what it's for, then
 * its rows. The face opens Edit Profile.
 */
import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { applyBotPicture, usePictureDrop } from '@/features/profile/BotEditing'
import { profileDrafts } from '@/features/profile/drafts'
import { type ProfilePageProps, profilePageExtensions, profileSectionExtensions } from '@/features/profile/extensions'
import { ManageSection } from '@/features/profile/ManageSection'
import { ProfileForm, ProfileSection } from '@/features/profile/ProfileParts'
import { NextRoutines, type ProfilePage, ProfileRows } from '@/features/profile/ProfileRows'

export function Overview({
  gateway,
  contact,
  layout,
  open,
  lists,
  removed,
  nameRef
}: ProfilePageProps & {
  layout: 'panel' | 'page'
  open: (page: ProfilePage) => void
  lists: Pick<Parameters<typeof ProfileRows>[0], 'routines' | 'skills' | 'apps'>
  removed: () => void
  /** The name in the page: once it has scrolled away, the bar says it. */
  nameRef: RefObject<HTMLHeadingElement | null>
}) {
  const pageProps = { gateway, contact }
  const editing = gateway.botEditingUnavailable === null
  const drop = usePictureDrop(editing, (file) => void applyBotPicture(gateway, contact, file))
  const drafts = useModel(profileDrafts)
  const unsaved = drafts.get(gateway.id, contact.id, 'name') !== null || drafts.get(gateway.id, contact.id, 'about') !== null
  const phone = layout === 'page'
  const about = contact.details?.description?.trim()
  return (
    <ProfileForm>
      <div className="flex flex-col items-center text-center">
        <button
          type="button"
          {...drop.handlers}
          data-page="edit"
          aria-label={`Edit ${contact.name}’s profile`}
          title="Edit Profile"
          onClick={() => open('edit')}
          className="ui-press relative cursor-pointer rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-4 focus-visible:ring-offset-window"
        >
          <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={phone ? 96 : 76} showsStatus={false} />
          {drop.isTarget && <span className="absolute inset-0 rounded-full border-2 border-dashed border-ink/40" aria-hidden="true" />}
        </button>
        <h2 ref={nameRef} dir="auto" className={cn('mt-3 line-clamp-2 max-w-full text-ink [overflow-wrap:anywhere]', phone ? 'text-[24px] leading-tight font-semibold' : 'text-[19px] leading-snug font-medium')}>
          {contact.name}
        </h2>
        <StatusLine gateway={gateway} contact={contact} />
        {unsaved && (
          <button type="button" className="mt-2 cursor-pointer rounded-full bg-needs-you-fill px-3 py-1 text-[12.5px] text-needs-you-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11 pointer-coarse:px-4" onClick={() => open('edit')}>
            You have changes that aren’t saved
          </button>
        )}
      </div>
      {about && <About text={about} />}
      {profileSectionExtensions()
        .filter((section) => !section.inSettings)
        .map((section) => (
          <div key={section.id} className="empty:hidden">
            {section.render({ ...pageProps, layout, open })}
          </div>
        ))}
      <ProfileRows {...lists} extensions={profilePageExtensions()} props={pageProps} open={open} />
      <NextRoutines list={lists.routines} open={() => open('routines')} />
      <ManageSection gateway={gateway} contact={contact} removed={removed} />
    </ProfileForm>
  )
}

/** What the Bot is doing, or why it can't be reached. */
function StatusLine({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const kind = gateway.linkState.kind
  const status =
    kind === 'connecting' ? 'Connecting…' : kind === 'offline' ? 'Offline' : contact.activity === 'working' ? 'Working' : contact.activity === 'needsYou' ? 'Needs you' : 'Online'
  return (
    <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-secondary-ink">
      {/* The sidebar badge's colour for a Bot that needs you; otherwise the connection's. */}
      <span className={cn('size-[7px] rounded-full', kind !== 'online' ? 'bg-secondary-ink' : contact.activity === 'needsYou' ? 'bg-needs-you-ink' : 'bg-online')} aria-hidden="true" />
      {status}
    </p>
  )
}

/** What the Bot is for, faded after a few lines until Show more. */
function About({ text }: { text: string }) {
  const [whole, setWhole] = useState(false)
  const [isLong, setLong] = useState(false)
  const words = useRef<HTMLParagraphElement>(null)
  const id = useId()
  // Measured as drawn, so Show more is there only when something is cut.
  useLayoutEffect(() => {
    const element = words.current
    if (!element) return
    const measure = () => setLong(element.scrollHeight > cutHeight + 24)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text])
  const cut = isLong && !whole
  return (
    <ProfileSection title="About">
      <div className={cn('overflow-hidden px-3.5 py-1.5', cut && 'profile-about-cut')} style={cut ? { maxHeight: cutHeight } : undefined}>
        <p ref={words} id={id} dir="auto" className="text-[14px] leading-[21px] whitespace-pre-wrap text-ink select-text [overflow-wrap:anywhere]">
          {text}
        </p>
      </div>
      {isLong && (
        <button
          type="button"
          aria-expanded={whole}
          aria-controls={id}
          onClick={() => setWhole(!whole)}
          className="mx-auto min-h-8 cursor-pointer rounded-full px-3 text-[13px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11"
        >
          {whole ? 'Show less' : 'Show more'}
        </button>
      )}
    </ProfileSection>
  )
}

/** Four lines and the start of a fifth. */
const cutHeight = 96
