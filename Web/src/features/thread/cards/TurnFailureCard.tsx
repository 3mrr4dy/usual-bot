/**
 * Port of UsualUI/Thread/TurnFailureCard.swift: a turn that ended without a whole reply
 * (`TurnFailure`). What happened in plain words, Hermes's own words under it, one button, and the
 * error code to copy. It stands where the turn's notice is, until something follows it; ✕ leaves the
 * notice. A reply you stopped keeps its "Stopped" line, with Carry On.
 *
 * Set Up Model and Sign In Again open the Model page over the chat where Hermes has its routes, as
 * Update Key does for the main Bot; otherwise Sign In Again and Update Key open Hermes's own settings
 * on the gateway in a new tab, and Set Up Model stands as Try Again.
 */
import { ChevronDown, Clock, CreditCard, Cpu, TextQuote, TriangleAlert, UserX, X, type LucideIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ModelList, useModelPicking } from '@/features/composer/ModelPicker'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { ModelSetupSheet } from '@/features/setup/ModelSettings'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { modelSetup, type ModelSetup } from '@/model/setup/modelSetup'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import type { ErrorCode } from '@/model/report/errorCode'
import { type FailureAction, failureAction, failureErrorCode, failureHint, failureTitle, limitTime, type TurnFailure } from '@/model/chat/turnFailure'
import { ErrorCodeLine } from '@/features/report/ErrorCodeLine'
import { CardActions, CardButton, type CardButtonTone, CardHeader, CardNote, CardSurface } from '@/features/thread/cards/Card'

const symbols: Record<TurnFailure['reason']['kind'], LucideIcon> = {
  signIn: UserX,
  billing: CreditCard,
  limit: Clock,
  model: Cpu,
  noModel: Cpu,
  cutOff: TextQuote,
  stopped: TextQuote,
  other: TriangleAlert
}

export function TurnFailureCard({ gateway, thread, failure, contact }: { gateway: GatewayModel; thread: ChatThread; failure: TurnFailure; contact: Contact }) {
  useModel(thread)
  const setup = modelSetup(gateway)
  useModel(setup)
  const agentName = contact.name
  const carryOn = (tone: CardButtonTone) => (
    <CardButton tone={tone} disabled={!thread.canSend || thread.state.isRunning} onClick={() => thread.carryOn()} aria-description={`Asks ${agentName} to go on from where the reply stopped`}>
      Carry On
    </CardButton>
  )
  if (failure.reason.kind === 'stopped') {
    return (
      <div className="flex w-full items-center justify-center gap-1">
        <span className="text-[13px] text-secondary-ink">Stopped</span>
        {carryOn('quiet')}
      </div>
    )
  }
  const title = failureTitle(failure) ?? `${agentName} couldn’t reply.`
  const detail = failure.detail !== null && failure.detail !== title ? failure.detail : null
  const page = thread.hermesPage(failure)
  const action = failureAction(failure)
  const models = action ? modelPage(setup, action, contact) : null
  const hint = failureHint(failure, page !== null || models !== null)
  const code = failureErrorCode(failure)
  return (
    <CardSurface label={title}>
      <CardHeader icon={symbols[failure.reason.kind]} title={title} trailing={<IconButton label="Dismiss" icon={X} look="plain" size={28} className="-mt-0.5 -mb-1.5" onClick={() => thread.dismissFailure()} />}>
        {/* All of Hermes's words, scrolled when long. */}
        {detail && <CardNote className="thin-scroll max-h-40 overflow-y-auto select-text">{detail}</CardNote>}
        {hint && <CardNote className="text-ink">{hint}</CardNote>}
      </CardHeader>
      <ActionRow
        thread={thread}
        action={action}
        contact={contact}
        page={page}
        models={models}
        online={gateway.linkState.kind === 'online'}
        carryOn={() => carryOn('primary')}
        code={code}
      />
    </CardSurface>
  )
}

/**
 * The Model page, where Hermes has its routes. It signs in and keeps keys for the main Bot: a sign-in
 * is shared with Bots made here, but another Bot's key is its own copy.
 */
function modelPage(setup: ModelSetup, action: FailureAction, contact: Contact): ModelSetup | null {
  if (setup.phase.kind === 'unsupported') return null
  switch (action.kind) {
    case 'signInAgain':
    case 'setUpModel':
      return setup
    case 'updateKey':
      return contact.id === 'default' ? setup : null
    default:
      return null
  }
}

interface ActionProps {
  thread: ChatThread
  contact: Contact
  page: string | null
  models: ModelSetup | null
  online: boolean
  carryOn: () => ReactNode
}

/** What to do about it, with the error's code apart from it: for whoever helps you, so the Simple view keeps it behind Details. */
function ActionRow({ action, code, ...props }: ActionProps & { action: FailureAction | null; code: ErrorCode | null }) {
  const { thread } = props
  const { advancedView } = useChatPreferences()
  const [showsCode, setShowsCode] = useState(false)
  const codeId = useId()
  const line = code && <ErrorCodeLine code={code} className="gap-x-2.5 gap-y-0 px-1 [&>button]:min-h-[30px] [&>button]:text-secondary-ink [&>button]:hover:text-ink pointer-coarse:[&>button]:min-h-10" />
  const start = advancedView
    ? line
    : code && (
        <CardButton className="gap-1" aria-expanded={showsCode} aria-controls={showsCode ? codeId : undefined} aria-description="The error’s code, to copy or report" onClick={() => setShowsCode(!showsCode)}>
          Details
          <ChevronDown className={cn('size-3.5 opacity-70 transition-transform duration-150', showsCode && 'rotate-180')} aria-hidden="true" />
        </CardButton>
      )
  const details = !advancedView && showsCode && (
    <div id={codeId} className="card-part card-part-in px-2.5 py-1">
      {line}
    </div>
  )
  if (thread.retryAt !== null) {
    return (
      <>
        <CardActions start={start}>
          <span role="status" className="flex items-center gap-1.5 text-[13px] text-secondary-ink">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            Trying again at {limitTime(thread.retryAt)}
          </span>
          <CardButton onClick={() => thread.cancelRetryAtReset()} aria-description="Doesn’t try again by itself">
            Cancel
          </CardButton>
        </CardActions>
        {details}
      </>
    )
  }
  // The Model page opens whatever the chat's state.
  const unavailable = action && props.models === null ? thread.failureActionUnavailable : null
  if (!action && !code) return null
  return (
    <>
      {/* In words, not a tooltip: a phone has no pointer to hover with. */}
      {unavailable !== null && <CardNote className="px-3.5 pb-2">{unavailable}</CardNote>}
      <CardActions start={start}>{action && <ActionButton {...props} action={action} disabled={unavailable !== null} />}</CardActions>
      {details}
    </>
  )
}

function ActionButton({ thread, action, contact, page, models, online, carryOn, disabled }: ActionProps & { action: FailureAction; disabled: boolean }) {
  const [settingUp, setSettingUp] = useState(false)
  const tryAgain = (
    <CardButton tone="primary" disabled={disabled} onClick={() => void thread.tryAgainAfterFailure()}>
      Try Again
    </CardButton>
  )
  if (models !== null && (action.kind === 'signInAgain' || action.kind === 'updateKey' || action.kind === 'setUpModel')) {
    return (
      <>
        <CardButton tone="primary" onClick={() => setSettingUp(true)} aria-description="Opens what powers Hermes">
          {action.kind === 'signInAgain' ? 'Sign In Again' : action.kind === 'updateKey' ? 'Update Key' : 'Set Up Model'}
        </CardButton>
        {settingUp && <ModelSetupSheet setup={models} online={online} close={() => setSettingUp(false)} />}
      </>
    )
  }
  switch (action.kind) {
    case 'signInAgain':
    case 'updateKey':
      if (page === null) return tryAgain
      return (
        <CardButton tone="primary" disabled={disabled} onClick={() => window.open(page, '_blank', 'noopener,noreferrer')} aria-description="Opens Hermes’s settings on your gateway in a new tab">
          {action.kind === 'signInAgain' ? 'Sign In Again' : 'Update Key'}
        </CardButton>
      )
    case 'openBilling':
      return (
        <CardButton tone="primary" onClick={() => window.open(action.url, '_blank', 'noopener,noreferrer')} aria-description="Opens the provider’s billing page in a new tab">
          Add Credit
        </CardButton>
      )
    case 'switchModel':
      return <SwitchModel thread={thread} contact={contact} disabled={disabled} />
    case 'setUpModel':
    case 'tryAgain':
      return tryAgain
    case 'tryAgainAt':
      return (
        <CardButton tone="primary" disabled={disabled} onClick={() => thread.tryAgainAt(action.date)} aria-description={`Sends your message again at ${limitTime(action.date)}`}>
          Continue When the Limit Resets
        </CardButton>
      )
    case 'carryOn':
      return carryOn()
  }
}

function SwitchModel({ thread, contact, disabled }: { thread: ChatThread; contact: Contact; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const picking = useModelPicking(thread)
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) void thread.loadModels()
        }}
      >
        <PopoverTrigger asChild>
          <CardButton tone="primary" disabled={disabled || thread.model === null}>
            Switch Model
          </CardButton>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[300px] overflow-hidden bg-floating p-0 shadow-float">
          <ModelList thread={thread} agentName={contact.name} agentDefault={contact.details} picking={picking} dismiss={() => setOpen(false)} phone={false} />
        </PopoverContent>
      </Popover>
      {picking.alerts}
    </>
  )
}
