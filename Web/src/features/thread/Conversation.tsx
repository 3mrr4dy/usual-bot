/**
 * Port of UsualUI/Thread/TranscriptView.swift's body and `WhenShown`, and the `MessageActions`
 * ThreadPane.swift hands a chat's messages: the scrolling conversation with a Bot. Bubbles for you
 * and the Bot, what a finished turn did (a line before a session's answer, a small mark beside a Bot's reply),
 * exchanges with other Bots folded into one line, the cards waiting on you where they came in, and what the running turn is doing after the
 * newest message.
 */
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { botAccent } from '@/features/composer/accent'
import { composerState, useComposerState } from '@/features/composer/composerState'
import { quoteOfMessage, quoteOfSelection } from '@/features/composer/quotes'
import type { ViewedFile } from '@/features/files/fileSource'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { allExchanges } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import { newLineItem } from '@/model/chat/readState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { appearedAnnouncement, type WaitingCards } from '@/features/thread/announcements'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { ApprovalCard } from '@/features/thread/cards/ApprovalCard'
import { TurnFailureCard } from '@/features/thread/cards/TurnFailureCard'
import { ConnectCard } from '@/features/thread/cards/ConnectCard'
import { QuestionCard } from '@/features/thread/cards/QuestionCard'
import { SecretCard, VaultCard } from '@/features/thread/cards/SecretCards'
import { CardDeck, type CardSlot } from '@/features/thread/cards/CardDeck'
import { NoticeLine, ProgressLines } from '@/features/thread/FoldedLines'
import { ActivityLine, OpenedRunsContext } from '@/features/thread/StepLines'
import { ChatContactContext } from '@/features/thread/WorkingLine'
import { EmptyChatStart } from '@/features/thread/EmptyChatStart'
import { WidgetContext, type WidgetChat } from '@/features/thread/InlineWidget'
import { BotExchangeLine, ItemView } from '@/features/thread/ItemView'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { usePictureViewer } from '@/features/pictures/PictureViewer'
import { type MessageActions, MessageActionsContext } from '@/features/thread/messageActions'
import { BotDirectoryContext, type BotDirectory } from '@/features/thread/ReportLines'
import { DeliveryRecovery } from '@/features/thread/DeliveryRecovery'
import { OutboxBubbles } from '@/features/thread/OutboxBubbles'
import { useSealedInPlace } from '@/features/thread/replyStream'
import { StreamingReply } from '@/features/thread/StreamingReply'
import { ReplyTools } from '@/features/thread/ReplyTools'
import { replyTools, ReplyToolsContext } from '@/features/thread/replyToolsModel'
import { TurnWorkLine } from '@/features/thread/TurnWorkLine'
import { finishedWork } from '@/features/thread/turnWork'
import { DateLabel, Transcript } from '@/features/thread/Transcript'
import { WaitingAsksContext } from '@/features/thread/transcriptContext'
import { useFinderJump, useFinding } from '@/features/thread/chatFinder'
import { messagePins } from '@/features/thread/messagePins'
import { receivedCount } from '@/features/thread/NewMessagesPill'
import { copyChatLink, useLinkedMessage } from '@/features/shell/chatLinks'
import { useShell } from '@/features/shell/ShellContext'
// The profile's Earlier Chats section, which starts a new chat with this one's Bot.
import '@/features/profile/EarlierChatsSection'
import { NewChatLine } from '@/features/thread/NewChat'
import { useExportShortcut } from '@/features/thread/ExportChatSheet'
import { bubbleJoins } from '@/features/thread/bubbleGroups'
import { cardsIndex, foldedItems, isToolActivity, reconnectingWords, stoppingWords, type Row, shownItem, sourcesOf, spokenTexts, transcriptRows, widgetSuccession, workingWords } from '@/features/thread/transcriptRows'

/** Who a message is from and its words, for Reply's quote; `null` for lines that aren't messages. */
function quoted(item: TranscriptItem, agentName: string): { author: string; text: string } | null {
  const content = item.content
  if (content.kind === 'user') return { author: 'You', text: content.text }
  if (content.kind === 'assistant') return { author: agentName, text: content.text }
  if (content.kind === 'routine') return { author: fromRoutine(content.name), text: content.output }
  return null
}

export function Conversation({ gateway, contact, thread, openFile }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; openFile: (file: ViewedFile) => void }) {
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const shell = useShell()
  const preferences = useChatPreferences()
  useExportShortcut(shell, gateway, contact, thread)
  const composer = useComposerState(gateway.id, contact.id)
  const showsTools = preferences.advancedView
  const agentName = contact.name
  const session = contact.id.startsWith('session:')
  const items = thread.state.items
  const running = thread.state.isRunning

  // MARK: Jumps: a search hit in the address, or the message the chat was marked unread from.

  const [returnJump, setReturnJump] = useState<number | null>(null)
  const routeJump = route.messageId === null || Number.isNaN(Number(route.messageId)) ? null : Number(route.messageId)
  // Find, your messages, a quote or a pin (`ChatFinder`).
  const finder = useFinding(contact.id, items, () => thread.hasFullHistory)
  const finderJump = useFinderJump(finder)
  const linkJump = useLinkedMessage(gateway.id, contact.id, items, { complete: thread.phase === 'ready' && thread.hasFullHistory, missing: (text) => finder?.say(text) })
  const target = routeJump ?? linkJump.target ?? finderJump ?? returnJump
  /** Anew for each jump, so a second one to the same message opens what it's folded into again. */
  const [jumpedTo, setJumpedTo] = useState<{ id: number } | null>(null)
  useEffect(() => {
    if (target !== null) setJumpedTo({ id: target })
  }, [target])

  // Opening the chat reads it, unless a search is taking you somewhere already. Once per visit:
  // a second call would take the NEW line away.
  const openedOnce = useRef(false)
  useEffect(() => {
    if (openedOnce.current) return
    openedOnce.current = true
    const id = thread.opened()
    if (id !== null && routeJump === null) setReturnJump(Number(id))
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread])

  // MARK: The cards waiting on you, kept after the items there were when they appeared.

  const waiting: WaitingCards = { approvals: thread.approvals.length, questions: thread.questions.length, secrets: thread.secrets.length, vault: thread.vaultPrompts.length, connections: thread.connection ? 1 : 0 }
  const hasCards = waiting.approvals + waiting.questions + waiting.secrets + waiting.vault + waiting.connections > 0
  const lastId = items.length === 0 ? -1 : items[items.length - 1].id
  const [cardsAfter, setCardsAfter] = useState<number | null>(() => (hasCards ? lastId : null))
  const load = thread.transcriptLoad
  // The last card keeps its place until it has folded away (`CardDeck`).
  const [holdsCards, setHoldsCards] = useState(hasCards)
  if (hasCards && !holdsCards) setHoldsCards(true)
  useEffect(() => {
    if (hasCards) setCardsAfter(lastId)
    else if (!holdsCards) setCardsAfter(null)
    // A message you send while one waits, and the answer, come after it like any other message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCards, holdsCards, load])
  const cardsAt = cardsIndex(items, hasCards || holdsCards ? cardsAfter : null)

  // A card may be out of sight, or the screen reader elsewhere in the chat.
  const waitingKey = Object.values(waiting).join(',')
  const waitingBefore = useRef(waiting)
  useEffect(() => {
    const text = appearedAnnouncement(waitingBefore.current, waiting, agentName)
    if (text) announce(text)
    waitingBefore.current = waiting
    // Keyed by the counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingKey, agentName])

  // MARK: What the running turn is doing.

  /** The turn running now is one for another Bot: what it does shows inside its folded line. */
  const runsForABot = running && thread.turnIsForABot
  // A card with nothing after it is what the Bot waits for, so it isn't thinking. Once you write
  // after the card, the Bot is working on that.
  const active = running && !runsForABot && (!hasCards || cardsAt < items.length || thread.stopping)
  /** Between the gateway going and coming back, what the turn does is unknown. */
  const lost = !gateway.isDemo && !gateway.linkState.isOnline
  const { live: doing, replyClock } = thread.state
  // In Bot chats the typing line holds the place of a complete message. The gateway
  // still receives stop/queue and approval events immediately in either mode.
  const progressive = session || preferences.streamBotReplies
  const writing = !progressive && thread.state.showsWords
  const now = active ? workingWords({ draft: writing ? thread.state.draft : '', live: doing, items, replyClock, turnStartIndex: thread.state.turnStartIndex }, showsTools) : null
  const working = !now ? null : lost ? { text: reconnectingWords } : thread.stopping ? { text: stoppingWords } : now
  const streams = progressive && running && !runsForABot && thread.state.showsWords
  const lastShown = streams ? items.findLast((item) => showsTools || !isToolActivity(item)) : undefined
  /** The way your last message reads, which the reply's first words most likely do too. */
  const asked = useMemo(() => {
    const last = items.findLast((item) => item.content.kind === 'user')?.content
    return last?.kind === 'user' ? textDirection(last.text.slice(0, 500)) : undefined
  }, [items])
  const content = useRef<HTMLDivElement>(null)
  const drawn = useRef(false)
  const drawnWords = useRef('')
  /** Its first words are on screen: a few that may still turn out to be a file's name don't show at once. */
  const [speaks, setSpeaks] = useState(false)
  if (speaks && !streams) setSpeaks(false)
  const onDrawn = useCallback(() => {
    drawn.current = true
    setSpeaks(true)
  }, [])
  useSealedInPlace({ content, drawn, written: drawnWords, load, items, streams })
  // The tools used since the Bot last said something open under the waiting line; once it speaks, they're a line of their own there.
  const newest = items[items.length - 1]
  const currentRun = working && !writing && !speaks && showsTools && newest?.content.kind === 'activity' ? newest.content.steps : null
  const [openedRuns] = useState(() => new Set<string>())

  // MARK: What the rows share.

  const exchanges = useMemo(() => allExchanges(items), [items])
  const { turnStartIndex: turnStart, replyTimes: times } = thread.state
  // One Hermes starts itself can come without a message: only having seen it begin parts it from the turn before.
  const [begun, setBegun] = useState(() => ({ load, after: new Set<number>() }))
  if (begun.load !== load) setBegun({ load, after: new Set() })
  const turnsAfter = begun.after
  if (running && turnStart > 0 && replyClock?.missedEvents === false && items[turnStart - 1]) turnsAfter.add(items[turnStart - 1].id)
  const works = useMemo(() => finishedWork(items, { running, turnStart, times, exchanges, turnsAfter, showsTools, session }), [items, running, turnStart, times, exchanges, turnsAfter, showsTools, session])
  const folded = useMemo(() => foldedItems(works), [works])
  /** Where they have a line of their own. */
  const worksAt = useMemo(() => new Set(works.filter(({ beside }) => !beside).map(({ at }) => at)), [works])
  const usedAt = useMemo(() => new Map(session ? [] : works.map((work) => [work.at, replyTools(work, items, showsTools)])), [session, works, items, showsTools])
  // The line of a turn's work has the date of what it stands for.
  const datedItems = useMemo(() => (showsTools && works.length === 0 ? items : items.filter((item, at) => worksAt.has(at) || (!folded.has(at) && (showsTools || !isToolActivity(item))))), [items, showsTools, works, folded, worksAt])
  /** The turn that ran here just ended: its work was on screen, and folds from there. */
  const [turn, setTurn] = useState({ running, load, ended: false })
  if (turn.running !== running || turn.load !== load) setTurn({ running, load, ended: turn.running && !running && turn.load === load })
  const readable = thread.readableItems()
  const newLineValue = thread.newLine ? newLineItem(thread.newLine, readable) : null
  const newLine = newLineValue === null ? null : Number(newLineValue)

  const actions = useChatActions(gateway, contact, thread)
  const pictures = usePictureViewer(items, agentName, contact.id)
  const media = useMediaContext(gateway, contact, thread, openFile, pictures.open)
  const turnsEnded = thread.turnsEnded
  const widgets = useMemo<WidgetChat>(() => ({ send: (prompt) => thread.sendFromWidget(prompt), turnsEnded, succession: widgetSuccession(items) }), [thread, turnsEnded, items])
  const directory = useMemo<BotDirectory>(() => ({ contacts: gateway.contacts.filter((bot) => bot.kind === 'agent'), open: (id) => navigation.openContact(id) }), [gateway.contacts, navigation])
  const asks = thread.waitingAsks
  const asksKey = [...asks].join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const waitingAsks = useMemo(() => asks, [asksKey])

  const live = runsForABot ? null : (
    <>
      {/* First, where the finished message will be. */}
      {running && <StreamingReply thread={thread} agentName={agentName} joinsAbove={lastShown?.content.kind === 'assistant'} streams={streams} working={working} steps={currentRun} still={lost} session={session} asked={asked} drawnWords={drawnWords} onDrawn={onDrawn} />}
      {showsTools && <ProgressLines todos={thread.state.live.countedTodos} helpers={thread.state.live.helpers} thread={thread} />}
    </>
  )

  const slots: CardSlot[] = [
    ...thread.vaultPrompts.map((prompt) => ({
      id: prompt.id,
      isPrivate: true,
      card: (
        <VaultCard
          prompt={prompt}
          agentName={agentName}
          isUnencrypted={thread.isLinkUnencrypted}
          disabled={!thread.answersGo}
          onAnswer={(secret, identifier, allows) => thread.answerVault(prompt, secret, identifier, allows)}
          onSkip={() => thread.skipVault(prompt)}
        />
      )
    })),
    ...(thread.connection ? [{ id: thread.connection.request.id, card: <ConnectCard thread={thread} card={thread.connection} agentName={agentName} /> }] : []),
    ...thread.approvals.map((approval) => ({
      id: approval.id,
      card: (
        <ApprovalCard
          approval={approval}
          agentName={agentName}
          disabled={!thread.answersGo}
          onAnswer={(choice) => thread.answerApproval(approval, choice)}
          onDenyAndStop={thread.state.isRunning ? () => thread.denyAndStop(approval) : undefined}
          onSettings={() => showApprovalSettings(shell, gateway, contact.id)}
        />
      )
    })),
    ...thread.questions.map((prompt) => ({
      id: prompt.id,
      card: (
        <QuestionCard
          prompt={prompt}
          agentName={agentName}
          answersFromBox={thread.questionTheBoxAnswers?.id === prompt.id}
          disabled={!thread.answersGo}
          onAnswer={(answers) => thread.answerQuestion(prompt, answers)}
          onSkip={() => thread.skipQuestion(prompt)}
        />
      )
    })),
    ...thread.secrets.map((prompt) => ({
      id: prompt.id,
      isPrivate: true,
      card: <SecretCard prompt={prompt} agentName={agentName} isUnencrypted={thread.isLinkUnencrypted} disabled={!thread.answersGo} onAnswer={(value) => thread.answerSecret(prompt, value)} onSkip={() => thread.skipSecret(prompt)} />
    }))
  ]
  const cards = <CardDeck cards={slots} onEmpty={() => setHoldsCards(false)} />

  /** What you wrote offline, at the end of the chat (`OutboxBubbles`). */
  const outbox = thread.outbox
  const undelivered = thread.undelivered
  const recovers = undelivered.length > 0 || thread.replyIsMissing
  /** What follows the message you're rewriting shows faded: Send replaces it. */
  const editing = composer.editing
  const renderRow = (row: Row, dates: ReadonlyMap<number, string>): ReactNode => {
    switch (row.kind) {
      case 'live':
        return live
      case 'cards':
        return cards
      case 'outbox':
        return (
          <div className="flex flex-col gap-3">
            {recovers && <DeliveryRecovery gateway={gateway} contact={contact} thread={thread} />}
            {outbox.length > 0 && <OutboxBubbles thread={thread} messages={outbox} />}
          </div>
        )
      case 'exchange': {
        const exchange = row.exchange
        const first = items[exchange.start]
        const date = first ? dates.get(first.id) : undefined
        const inside = (id: number | null) => id !== null && items.slice(exchange.start, exchange.end).some((item) => item.id === id)
        return (
          <>
            {date && <DateLabel text={date} />}
            <BotExchangeLine exchange={exchange} items={items} agentName={agentName} scope={contact.id} running={runsForABot && exchange.end === items.length} reveals={inside(jumpedTo?.id ?? null)} />
          </>
        )
      }
      case 'work': {
        const { work } = row
        const at = items[work.at]
        const date = at && dates.get(at.id)
        const used = usedAt.get(work.at)
        const fades = editing !== null && at !== undefined && at.id > editing
        const said = work.folded.some((index) => items[index].content.kind === 'assistant')
        return (
          <>
            {date && <DateLabel text={date} />}
            {/* A Bot's turn that ended without a reply for it to stand beside. */}
            {used ? (
              <div className={cn('transition-opacity duration-150', fades && 'opacity-40')}>
                <ReplyTools used={used} />
              </div>
            ) : (
              <TurnWorkLine
                work={work}
                items={items}
                showsTools={showsTools}
                name={`work-${load}-${work.id}`}
                folds={turn.ended && work === works[works.length - 1] && (showsTools || said)}
                reveals={jumpedTo && work.folded.some((index) => items[index].id === jumpedTo.id) ? jumpedTo : null}
                faded={fades}
              />
            )}
          </>
        )
      }
      case 'item': {
        const item = items[row.index]
        // The line of the work before it has it.
        const date = worksAt.has(row.index) ? undefined : dates.get(item.id)
        const shown = shownItem(items, row.index)
        const joined = bubbleJoins(items, row.index, { dates, newLine, showingTools: showsTools, folded, worksAt })
        const isLast = row.index === items.length - 1
        const failure = thread.state.failure
        // One that still runs: a finished turn's are in its work.
        if (item.content.kind === 'activity') {
          return (
            <>
              {date && <DateLabel text={date} />}
              {!(isLast && currentRun) && (
                <div className={cn('transition-opacity duration-150', editing !== null && item.id > editing && 'opacity-40')}>
                  <ActivityLine steps={item.content.steps} agentName={agentName} took={running && row.index >= turnStart ? 0 : undefined} />
                </div>
              )}
            </>
          )
        }
        return (
          <>
            {date && <DateLabel text={date} />}
            {failure?.noticeId === item.id ? (
              // The last turn's failure, with what to do about it, where its notice would be.
              <TurnFailureCard gateway={gateway} thread={thread} failure={failure} contact={contact} />
            ) : (
              <div className={cn('transition-opacity duration-150', editing !== null && item.id > editing && 'opacity-40')}>
                <ReplyToolsContext.Provider value={usedAt.get(row.index) ?? null}>
                  <ItemView item={shown} scope={contact.id} agentName={agentName} joinsAbove={joined.above} joinsBelow={joined.below} spokenTexts={spokenTexts(shown, items, row.index)} sources={sourcesOf(items, row.index)} writing={running && isLast} />
                </ReplyToolsContext.Provider>
              </div>
            )}
          </>
        )
      }
    }
  }

  const arrival = [items.length, running ? 1 : 0, waitingKey, thread.state.live.todos.length > 0 ? 1 : 0, thread.state.live.helpers.length > 0 ? 1 : 0, outbox.length, undelivered.length, thread.replyIsMissing ? 1 : 0].join('|')
  const written = useMemo(() => items.filter((item) => item.content.kind === 'user').length, [items])
  // One waiting offline counts from the start, as in a room: writing it brings the end into view, and its going doesn't.
  const sent = written + outbox.length
  const received = useMemo(() => receivedCount(items), [items])

  const header = (
    <>
      {!session && <NewChatLine shell={shell} gateway={gateway} contact={contact} />}
      {thread.banner && <NoticeLine text={thread.banner} />}
      {items.length === 0 && !running && !hasCards && outbox.length === 0 && <EmptyChatStart contact={contact} send={(text) => thread.send(text)} />}
    </>
  )

  return (
    <MessageActionsContext.Provider value={actions}>
      <MediaContext.Provider value={media}>
        <WidgetContext.Provider value={widgets}>
          <ChatContactContext.Provider value={contact}>
            <OpenedRunsContext.Provider value={openedRuns}>
            <BotDirectoryContext.Provider value={directory}>
              <WaitingAsksContext.Provider value={waitingAsks}>
                {/* Your bubbles take the colour of this Bot's Send button (`.bot-chat` in styles.css). */}
                <div ref={content} className={session ? 'contents' : 'bot-chat contents'} style={session ? undefined : { '--bot-accent': botAccent(contact.id, contact.tint) } as CSSProperties}>
                  <Transcript
                    items={items}
                    load={load}
                    placeKey={`${gateway.id}/${contact.id}`}
                    rows={(start) => [...transcriptRows(items, cardsAt, start, exchanges, showsTools, works), ...(outbox.length > 0 || recovers ? [{ kind: 'outbox', id: -3 } as const] : [])]}
                    renderRow={renderRow}
                    datedItems={datedItems}
                    newLine={newLine}
                    target={target}
                    onJumped={() => {
                      if (routeJump !== null) navigation.clearMessageJump()
                      else if (linkJump.target !== null) linkJump.taken()
                      else if (finderJump !== null) finder?.jumpTaken()
                      else setReturnJump(null)
                    }}
                    arrival={arrival}
                    sent={sent}
                    received={received}
                    header={header}
                    label={session ? 'Session messages' : `Conversation with ${agentName}`}
                  />
                </div>
                {pictures.viewer}
              </WaitingAsksContext.Provider>
            </BotDirectoryContext.Provider>
            </OpenedRunsContext.Provider>
          </ChatContactContext.Provider>
        </WidgetContext.Provider>
      </MediaContext.Provider>
    </MessageActionsContext.Provider>
  )
}

/**
 * What you can do to a chat's messages. Reply and selected words go into the box as quotes; Edit,
 * Try Again and Undo go through the box's state, which asks first when they remove more than the
 * last exchange. Made again only when what they decide on changes, so the rows aren't all built
 * again with each word of a reply; the menu itself is worked out as it opens.
 */
function useChatActions(gateway: GatewayModel, contact: Contact, thread: ChatThread): MessageActions {
  const name = contact.name
  const decides = [thread.lastSent?.id, thread.retryReply?.id, thread.rewindUnavailable, thread.tryAgainUnavailable, thread.isAttached, thread.phase].join('|')
  return useMemo<MessageActions>(() => {
    const composer = () => composerState(gateway.id, contact.id)
    return {
      agentName: name,
      canReact: (item) => thread.canReact(item),
      react: (emoji, item) => thread.react(emoji, item),
      reply: (item) => {
        const quote = quoted(item, name)
        if (quote) composer().reply(gateway.drafts, quoteOfMessage(quote.author, quote.text))
      },
      quote: (item, words) => {
        const author = quoted(item, name)?.author ?? name
        composer().reply(gateway.drafts, quoteOfSelection(author, words))
      },
      canEdit: (item) => item.content.kind === 'user',
      canRetry: (item) => item.id === thread.retryReply?.id,
      canRewind: (item) => item.id === thread.lastSent?.id,
      rewindUnavailable: (item) => (item.id === thread.retryReply?.id ? thread.tryAgainUnavailable : thread.rewindUnavailable),
      edit: (item) => composer().startEditing(gateway.drafts, item),
      retry: () => composer().tryAgain(thread),
      undo: () => composer().undo(thread),
      markUnread: contact.id.startsWith('session:') ? null : (item) => gateway.markUnread(contact, thread.readableItems().find((readable) => readable.id === item.id) ?? null),
      pins: contact.id.startsWith('session:') ? null : messagePins(gateway, contact.id, (item) => (item.content.kind === 'user' ? 'You' : name)),
      copyLink: contact.id.startsWith('session:') ? null : (item) => copyChatLink(gateway.id, contact.id, item)
    }
    // `decides` stands for what the menu's choices read from the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contact, thread, name, decides])
}

/** Where a chat's media comes from: the Bot's files on the gateway, or images you sent from this browser. */
function useMediaContext(gateway: GatewayModel, contact: Contact, thread: ChatThread, openFile: (file: ViewedFile) => void, openPicture: MediaSource['openPicture']): MediaSource {
  const opener = useRef(openFile)
  useEffect(() => {
    opener.current = openFile
  }, [openFile])
  const profile = profileOf(contact)
  const sessionId = thread.sessionId ?? contact.chatId ?? null
  const isOnline = gateway.linkState.isOnline
  return useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile, sessionId, isDemo: gateway.isDemo, sentImages: thread.sentImages, openFile: (file) => opener.current(file), openPicture, isOnline }),
    [gateway.id, gateway.isDemo, profile, sessionId, thread.sentImages, openPicture, isOnline]
  )
}
