/**
 * Port of UsualUI/Thread/ConnectCard.swift and SignInPage.swift: the Bot asking to connect apps,
 * answered right in the chat. Connect opens each app's sign-in page in a new tab, and Hermes moves
 * the row when the vendor says you're done. The Bot's reply waits until every app is connected or
 * skipped, or five minutes pass.
 */
import { CircleCheck, Link2, LoaderCircle } from 'lucide-react'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ConnectionCard as Card, connectionOffer, isList } from '@/model/chat/connectionRequest'
import type { ConnectionTarget } from '@/model/apps/connectionTarget'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { CardActions, CardButton, type CardButtonTone, CardHeader, CardNote, CardOffline, CardStatus, CardSurface } from '@/features/thread/cards/Card'

const listFormat = new Intl.ListFormat(undefined, { type: 'conjunction' })

function cardTitle(card: Card, agentName: string): string {
  if (isList(card.request)) return `${agentName} wants you to connect apps`
  return `${agentName} wants to connect ${listFormat.format(card.request.targets.map((target) => target.title))}`
}

function cardNote(card: Card, agentName: string): string {
  const first = card.request.targets.find((target) => target.instructions)?.instructions
  if (first) return first
  if (card.request.targets.every((target) => target.kind === 'mcp')) return `You sign in on the app’s own page. Hermes keeps the sign-in on your gateway for ${agentName}.`
  return `You sign in on the app’s own page. Hermes keeps the account in your Nous Portal for ${agentName}.`
}

/** Opens an app's sign-in page in a new tab. It never comes back here (it ends on the vendor's done page), and Hermes reports the result. */
function openSignIn(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function ConnectCard({ thread, card, agentName }: { thread: ChatThread; card: Card; agentName: string }) {
  const request = card.request
  const canAnswer = thread.isAttached
  const title = cardTitle(card, agentName)
  const alone = request.targets.length === 1
  const notes = (
    <>
      {!canAnswer && <CardOffline />}
      {card.problem && <CardStatus tone="problem">{card.problem}</CardStatus>}
    </>
  )
  // One answer for the whole request, so among several apps it stands under their buttons, not in a row of one.
  const notNow = (
    <CardButton disabled={!canAnswer} aria-description={`${agentName} goes on without ${alone ? 'this app' : 'these apps'}`} onClick={() => thread.skipConnection()}>
      Not now
    </CardButton>
  )
  if (isList(request)) {
    return (
      <CardSurface label={title}>
        <CardHeader icon={Link2} title={title}>
          {request.suggested && request.suggested.length > 0 && <CardNote className="text-ink">Suggested: {listFormat.format(request.suggested)}</CardNote>}
          <CardNote>Connect them on {agentName}’s Apps page, then choose Done.</CardNote>
        </CardHeader>
        {notes}
        <CardActions>
          <CardButton tone="primary" disabled={!canAnswer} onClick={() => thread.finishConnecting()}>
            Done
          </CardButton>
        </CardActions>
      </CardSurface>
    )
  }
  return (
    <CardSurface label={title}>
      <CardHeader icon={Link2} title={title}>
        <CardNote>{cardNote(card, agentName)}</CardNote>
      </CardHeader>
      <ul>
        {request.targets.map((target) => (
          <ConnectRow
            key={target.name}
            target={target}
            tone={alone ? 'primary' : 'soft'}
            isOpened={card.opened.includes(target.name)}
            isBusy={card.busy.includes(target.name)}
            canAnswer={canAnswer}
            beside={alone && notNow}
            connect={() => {
              const url = thread.connect(target)
              if (url) openSignIn(url)
            }}
            retry={() => thread.retryConnection(target)}
          />
        ))}
      </ul>
      {(!canAnswer || card.problem) && <div className="pt-1">{notes}</div>}
      {!alone && <CardActions>{notNow}</CardActions>}
    </CardSurface>
  )
}

function status(target: ConnectionTarget, isOpened: boolean): string | null {
  switch (target.state) {
    case 'connected':
      return 'Connected'
    case 'skipped':
      return 'Not now'
    case 'not_connected':
      return 'Not connected'
    case 'failed':
      return target.detail ? `Couldn’t connect: ${target.detail}` : 'Couldn’t connect. Try again.'
    case 'expired':
      return 'The sign-in link expired. Try again.'
    case 'pending':
    case 'initiated': {
      const offer = connectionOffer(target)
      if (offer.kind === 'elsewhere') return target.needsCredentials ? 'Needs details typed in. Set it up in the Hermes app.' : 'Set this up in the Hermes app.'
      // An MCP install or switch-on works on the gateway; a sign-in waits for its page.
      if (offer.kind === 'preparing') return target.kind === 'mcp' && target.action !== 'authorize' ? 'Connecting…' : 'Getting the sign-in page…'
      if (offer.kind === 'signIn' && isOpened) return 'Waiting for you to finish signing in…'
      return target.detail ?? null
    }
  }
}

/** One app on the card: its name, where it's at, and the one thing you can do about it. */
function ConnectRow({ target, tone, isOpened, isBusy, canAnswer, beside, connect, retry }: { target: ConnectionTarget; /** Filled when it's the only app; several alike stay soft. */ tone: CardButtonTone; isOpened: boolean; isBusy: boolean; canAnswer: boolean; /** Stands before the row's button. */ beside: React.ReactNode; connect: () => void; retry: () => void }) {
  const offer = connectionOffer(target)
  const isProblem = target.state === 'failed' || target.state === 'expired'
  const line = status(target, isOpened)
  let action: React.ReactNode = null
  if (isBusy) action = <LoaderCircle className="size-4 animate-spin text-secondary-ink motion-reduce:animate-none" role="img" aria-label="Sending" />
  else if (offer.kind === 'signIn')
    action = (
      <CardButton tone={isOpened ? 'quiet' : tone} disabled={!canAnswer} aria-label={isOpened ? `Open ${target.title} sign-in again` : `Connect ${target.title}`} onClick={connect}>
        {isOpened ? 'Open Again' : 'Connect'}
      </CardButton>
    )
  else if (offer.kind === 'approve')
    action = (
      <CardButton tone={tone} disabled={!canAnswer} aria-label={`Connect ${target.title}`} onClick={connect}>
        Connect
      </CardButton>
    )
  else if (offer.kind === 'retry')
    action = (
      <CardButton tone="soft" disabled={!canAnswer} aria-label={`Try connecting ${target.title} again`} onClick={retry}>
        Try Again
      </CardButton>
    )
  else if (offer.kind === 'preparing') action = <LoaderCircle className="size-4 animate-spin text-secondary-ink motion-reduce:animate-none" role="img" aria-label="Working" />
  else if (target.state === 'connected') action = <CircleCheck className="me-1 size-[18px] text-online" aria-hidden="true" />
  return (
    <li className="card-part flex min-h-[46px] flex-wrap items-center gap-2.5 py-1.5 ps-3.5 pe-2.5">
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-ink/8 text-[12px] font-semibold text-ink">
        {[...target.title][0]}
      </span>
      {/* Its words keep a readable width: in a narrow card the button goes under them. */}
      <span className="flex min-w-0 flex-[1_1_8rem] flex-col">
        <span dir={textDirection(target.title)} className="text-[14px] leading-5 text-ink max-sm:text-[16px]">{target.title}</span>
        <span aria-live="polite" dir={line ? textDirection(line) : undefined} className={cn('text-[12.5px] leading-[18px] max-sm:text-[14px]', isProblem ? 'text-danger' : 'text-secondary-ink')}>
          {line}
        </span>
      </span>
      {(action || beside) && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {beside}
          {action}
        </span>
      )}
    </li>
  )
}
