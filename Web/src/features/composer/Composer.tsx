/**
 * Port of UsualUI/Thread/Composer.swift: the message box under a chat with one Bot, and (through
 * `RoomComposer`) under a room. The chat's model, thinking and context are in the Bot's profile
 * (ChatModelSection). Return sends. While the Bot works, a message steers it, or waits in the queue
 * above the box for the reply to end, and the empty box's button stops it. Files go with a message
 * between turns, or wait with it in the queue.
 *
 * It brings its own margins (20 px at the sides and below; 12 px on a phone, above the home bar), so
 * put it flush under the conversation.
 */
import { type ReactNode, useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { botAccent } from '@/features/composer/accent'
import { activityChip, connectionChip, planLimitChip } from '@/features/composer/activityChips'
import { ActivityRow } from '@/features/composer/ActivityRow'
import { composerAccessories } from '@/features/composer/accessories'
import { ChatDropZone } from '@/features/composer/ChatDropZone'
import { type ComposerBar, ComposerFloor, composerFrameRoom } from '@/features/composer/ComposerBars'
import { composerShown, type ComposerState, useComposerState } from '@/features/composer/composerState'
import { ConnectionNotice, useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { SideQuestionButton } from '@/features/thread/SideCards'
import { MessageBox } from '@/features/composer/MessageBox'
import { QueuedMessages } from '@/features/composer/QueuedMessages'
import { RewindConfirmation } from '@/features/composer/RewindConfirmation'
import { editingLabel } from '@/features/composer/rewind'
import { RoomComposer } from '@/features/composer/RoomComposer'
import { StopFailedBar } from '@/features/composer/StopFailedBar'
import { pageSelection, selectionQuote } from '@/features/composer/selectionReply'
import '@/features/composer/ChatModelSection'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { PlanLimitNotice, usePlanLimitCrossed, usePlanLimitShown } from '@/features/usage/PlanLimits'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isPasted } from '@/model/chat/pastedText'
import { needsConfirmation } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { DraftEntry, DraftQuote } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useDraft, useGateway, useThread } from '@/model/react'
import { roomIdOf } from '@/model/rooms/room'
import { chatWarningText } from '@/model/usage/planLimit'

export function Composer({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  // The box for this chat is the one on screen: the chat before it lets go of its edit.
  useEffect(() => composerShown(gatewayId, contactId), [gatewayId, contactId])
  return (
    <ComposerFrame>
      {roomIdOf(contactId) !== null ? <RoomComposer gatewayId={gatewayId} contactId={contactId} /> : <ChatComposer gatewayId={gatewayId} contactId={contactId} />}
    </ComposerFrame>
  )
}

/**
 * The column the box sits in: as wide as the conversation's, with the box's own margins. In a wide
 * window 16 px from the bottom edge (PR #178), and the room above as `composerFrameRoom` says.
 */
export function ComposerFrame({ children }: { children: ReactNode }) {
  const { isPhone } = useShell()
  return (
    <div className={cn('relative w-full shrink-0', isPhone ? 'px-3 pb-[max(8px,calc(env(safe-area-inset-bottom)-var(--visible-bottom,0px)))]' : 'px-5 pb-4', composerFrameRoom(isPhone))}>
      <ComposerFloor />
      <div className="mx-auto flex w-full max-w-[var(--column-max)] flex-col gap-1.5">{children}</div>
    </div>
  )
}

function ChatComposer({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const gateway = useGateway(gatewayId)
  const thread = useThread(contactId)
  const draft = useDraft(contactId)
  const contact = gateway?.contact(contactId) ?? null
  // As on the Mac, the box waits for the chat to load.
  if (!gateway || !thread || !draft || !contact || thread.phase !== 'ready') return null
  return <ChatBox gateway={gateway} thread={thread} draft={draft} contact={contact} />
}

/** Words for why an edit can't go yet, or what it removes. */
function editLabel(thread: ChatThread, item: TranscriptItem): string {
  const isLast = item.id === thread.lastSent?.id
  return (isLast ? null : thread.rewindUnavailable) ?? editingLabel(thread.rewindCost(item))
}

/** What the empty box says: what a message would do now. Short, as a Bot's name can be long and a phone's box narrow. */
export function composerPlaceholder(thread: ChatThread, agentName: string): string {
  // The word the gateway's capsule, the chat's header and the profile use meanwhile.
  if (!thread.isAttached) return thread.canHold ? 'Connecting… Messages wait to send' : 'Connecting…'
  if (thread.questionTheBoxAnswers) return 'Type your answer'
  if (thread.contactId?.startsWith('session:')) return 'Write a message'
  return `Message ${agentName}`
}

const noQuotes: DraftQuote[] = []

function ChatBox({ gateway, thread, draft, contact }: { gateway: GatewayModel; thread: ChatThread; draft: DraftEntry; contact: Contact }) {
  const shell = useShell()
  // Which bars show can follow the view (branches are the Advanced view's).
  useChatPreferences()
  const composer = useComposerState(gateway.id, contact.id)
  const agentName = contact.name
  const session = contact.id.startsWith('session:')
  const edited = composer.editing === null ? null : (thread.state.items.find((item) => item.id === composer.editing) ?? null)
  const running = thread.state.isRunning

  useChatLoading(thread)
  useEditEnds(thread, composer, edited)

  // A queued message you edit puts its files back beside its text.
  const returned = thread.returnedAttachments
  useEffect(() => {
    if (returned.length === 0) return
    composer.addAttachments(returned)
    thread.returnedAttachments = []
  }, [returned, composer, thread])

  useShortcut('stopReply', () => thread.stop(), running)
  useShortcut('replyToSelection', () => {
    const quote = selectionQuote(pageSelection(), { fallbackAuthor: agentName })
    if (!quote) return false
    composer.reply(gateway.drafts, quote)
  })

  const send = (text: string) => {
    if (!edited) {
      composer.stopEditing()
      return thread.send(text)
    }
    const cost = thread.canRewind ? thread.rewindCost(edited) : null
    if (!cost) {
      if (edited.id === thread.lastSent?.id) {
        // A reply that started meanwhile can't be undone under it; the text goes as a new message.
        composer.stopEditing()
        thread.send(text)
      } else {
        // Steering the reply with words meant for an earlier point would make no sense: the edit
        // waits, and the box says for what.
        composer.setEditText(text)
      }
      return
    }
    if (needsConfirmation(cost)) {
      // The box emptied as it sent; the text stays until you've said yes.
      composer.setEditText(text)
      composer.askRewind({ request: { kind: 'edit', item: edited, text }, cost })
      return
    }
    composer.stopEditing()
    void thread.editMessage(edited, text)
  }

  const approval = thread.approvals[0]
  const placeholder = composerPlaceholder(thread, agentName)
  // With a goal at work, the box's Stop ends only the reply: the goal's own Stop Goal ends the goal.
  const stopLabel = thread.stopping ? 'Stopping…' : thread.goalPhase === 'working' ? 'Stop this reply. The goal carries on.' : session ? 'Stop reply' : `Stop ${agentName}`
  // Offline or reconnecting, a message waits in the chat and goes once it's back (`threadOutbox.ts`).
  const cantSend = thread.canSend || thread.canHold ? null : `${agentName}’s chat is reconnecting. What you wrote stays here; send it once it’s back.`
  const warning = thread.planLimitWarning
  const editing = composer.editing !== null

  // Everything between the conversation and the box is a short stack of strips (`ActivityRow`).
  const location = useLocation()
  const navigation = useShellNavigation()
  const accessoryProps = { gateway, contact, thread }
  const bars: ComposerBar[] = []
  const add = (key: string, kind: string, node: ReactNode) => {
    const chip = activityChip(kind, accessoryProps, () => navigation.openScreen('computer'))
    if (chip) bars.push({ key, kind, chip, node })
  }
  const connectionNoticed = useConnectionNoticed(gateway.linkState)
  const planLimitShown = usePlanLimitShown(warning, usePlanLimitCrossed(contact.id, thread.hasPlanLimits, warning))
  if (connectionNoticed) {
    const retry = () => gateway.reconnect()
    bars.push({
      key: 'connection',
      kind: 'connection',
      chip: connectionChip(gateway.linkState, retry),
      node: <ConnectionNotice state={gateway.linkState} subject={`${agentName}’s chat`} asOf={thread.detachedAt} onRetry={retry} />
    })
  }
  if (planLimitShown && warning) {
    const text = chatWarningText(warning, agentName)
    bars.push({ key: 'planLimit', kind: 'planLimit', chip: planLimitChip(warning, text), node: <PlanLimitNotice warning={warning} text={text} /> })
  }
  for (const accessory of composerAccessories()) {
    if (accessory.shows && !accessory.shows(accessoryProps)) continue
    add(accessory.id, accessory.kind?.(accessoryProps) ?? accessory.id, <accessory.render {...accessoryProps} />)
  }
  // What you wrote offline shows in the chat instead (`OutboxBubbles`).
  if (thread.queuedOnGateway.length > 0) add('queue', 'queue', <QueuedMessages thread={thread} />)
  if (thread.stopFailure !== null) add('stopFailed', 'stopFailed', <StopFailedBar thread={thread} />)

  return (
    <>
      <ChatDropZone enabled onDrop={(files) => composer.addAttachments(files)} />
      {composerAccessories().map((accessory) => accessory.watch && <accessory.watch key={`${accessory.id}-watch`} {...accessoryProps} />)}
      <ActivityRow key={contact.id} bars={bars} phone={shell.isPhone} place={location.pathname} />
      {(thread.canHold || thread.outbox.length > 0) && composer.attachments.some((file) => !isPasted(file.name)) && (
        // Long pastes alone go as their text, which can wait (`pastesGoAsText`).
        // Files go up to the gateway before their message, so they can't wait with it, nor go ahead of what does.
        <p className="px-3.5 text-[12px] text-secondary-ink">
          {thread.canHold ? 'Files can’t wait to send. They stay here until you’re connected.' : 'Files go once the messages waiting in the chat have sent.'}
        </p>
      )}
      <MessageBox
        conversation={contact.id}
        sideQuestions={thread.sideQuestions.length ? (size, focus) => <SideQuestionButton key={contact.id} thread={thread} size={size} focus={focus} /> : undefined}
        gatewayId={gateway.id}
        text={editing ? composer.editText : draft.text}
        onText={(text) => (editing ? composer.setEditText(text) : draft.setText(text))}
        placeholder={placeholder}
        isRunning={running}
        canSend={thread.canSend || thread.canHold}
        cantSend={cantSend}
        stopLabel={stopLabel}
        accent={session ? null : botAccent(contact.id, contact.tint)}
        attaching={{
          attachments: composer.attachments,
          add: (files) => composer.addAttachments(files),
          remove: (attachment) => composer.removeAttachment(attachment.id),
          update: (attachment) => composer.replaceAttachment(attachment),
          canSend: thread.takesAttachments,
          isUploading: thread.isUploading,
          uploads: thread.uploads,
          takesVoiceNotes: true,
          send: (text, files) => thread.sendWithAttachments(text, files),
          sent: (files) => composer.sent(files)
        }}
        // Your draft's own wait with it while you edit a message.
        quotes={editing ? noQuotes : draft.quotes}
        onQuotes={(quotes) => !editing && draft.setQuotes(quotes)}
        insertion={{ quote: composer.inserting, take: () => (composer.inserting = null) }}
        editing={edited ? { label: editLabel(thread, edited), stop: () => composer.stopEditing() } : null}
        startCall={thread.isAttached && !session ? () => shell.startCall(contact.id) : null}
        inCall={shell.calling !== null}
        transcriptionContactId={contact.id}
        commands={{ list: thread.commands, load: () => void thread.loadCommands() }}
        prefill={{ text: thread.prefill, take: () => (thread.prefill = null), ahead: !editing }}
        // An edit replaces the message and what follows it; it isn't one to queue.
        queue={thread.canQueue && !editing ? (text) => thread.enqueue(text) : null}
        send={send}
        stop={() => thread.stop()}
        focusRequests={composer.focusRequests}
        phone={shell.isPhone}
        approvalKeys={approval && !editing ? { choices: approval.choices, answer: (choice) => thread.answerApproval(approval, choice) } : null}
      />
      <RewindConfirmation composer={composer} thread={thread} agentName={agentName} />
    </>
  )
}

/**
 * The model catalog, with its subscription limits, and the context numbers, once the chat is live;
 * the limits again when a reply ends, as it used some of the subscription.
 */
function useChatLoading(thread: ChatThread) {
  const attached = thread.isAttached
  useEffect(() => {
    if (!attached) return
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined
    void Promise.all([thread.loadModels(), thread.loadUsage()]).then(() => {
      // Hermes fetches subscription limits in the background the first time it's asked.
      if (cancelled || thread.hasPlanLimits) return
      retry = setTimeout(() => void thread.loadModels(), 10_000)
    })
    return () => {
      cancelled = true
      clearTimeout(retry)
    }
  }, [thread, attached])

  const running = thread.state.isRunning
  const wasRunning = useRef(running)
  useEffect(() => {
    if (wasRunning.current && !running) void thread.refreshPlanLimits()
    wasRunning.current = running
  }, [thread, running])
}

/** An edit ends when its message goes, or the chat is loaded again: item IDs start over with each copy of it. */
function useEditEnds(thread: ChatThread, composer: ComposerState, edited: TranscriptItem | null) {
  const load = thread.transcriptLoad
  const shownLoad = useRef(load)
  useEffect(() => {
    if (load === shownLoad.current) return
    shownLoad.current = load
    composer.stopEditing()
  }, [load, composer])
  const gone = composer.editing !== null && edited === null
  useEffect(() => {
    if (gone) composer.stopEditing()
  }, [gone, composer])
}
