/**
 * Port of UsualUI/Screen/ComputerAskCard.swift and UsualUI/Thread/AllowedInChat.swift: two things
 * the row above a chat's message box opens. Registered with the composer when this module loads, at
 * Composer.swift's places on the Mac: the computer card first of all (-10), the allowed line last (60).
 */
import { LoaderCircle, Monitor, ShieldCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type ComposerAccessoryProps, registerAboveComposer } from '@/features/composer/accessories'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { screenStill } from '@/model/screen/screenStill'
import { ScreenStillPicture } from '@/features/screen/ComputerStill'
import { CardActions, CardButton, CardHeader, CardNote, CardStatus } from '@/features/thread/cards/Card'

/**
 * Opens over the message box when the Bot's newest reply asks you to do a step on its computer (sign in, a
 * code, a payment): the Bot's own sentence, and what to do. Hermes sends no event for this
 * (`computerAsk.ts`), and nothing on the gateway waits for the card. Like the Mac's, it shows a
 * still of the screen, so a gateway without `display.thumbnail` shows no card.
 */
/** The Bot's screen and its still, shared with the header's button and the screen panel. */
function useComputer({ gateway, contact }: Pick<ComposerAccessoryProps, 'gateway' | 'contact'>) {
  const app = useApp()
  const screen = useModel(useMemo(() => (contact.kind === 'agent' ? mediaHub(app).screen(gateway, contact) : null), [app, gateway, contact]))
  const still = useModel(useMemo(() => (screen ? screenStill(screen, () => gateway.onlineLink) : null), [screen, gateway]))
  return { screen, still }
}

/**
 * Whether the card can show: the chat can ask you to the Bot's computer while its screen is on and
 * the gateway has a still of it. The header's button reads the status; whether there are stills is
 * asked once here. Mounted whether the card shows or not, since the card's showing waits on it.
 */
function ComputerReadiness({ gateway, contact, thread }: ComposerAccessoryProps) {
  const { screen, still } = useComputer({ gateway, contact })
  const ready = gateway.isDemo || still?.offersHandoff === true
  const online = gateway.linkState.isOnline || gateway.isDemo
  const asksStill = online && still !== null && still.offersStill === null && screen?.hasScreen === true && screen.status?.running === true
  useEffect(() => {
    if (asksStill) void still?.refreshStill()
  }, [asksStill, still])
  useEffect(() => thread.setComputerReady(ready), [thread, ready])
  return null
}

function ComputerAskCard({ gateway, contact, thread }: ComposerAccessoryProps) {
  const navigation = useShellNavigation()
  const { screen, still } = useComputer({ gateway, contact })
  const [isFinishing, setIsFinishing] = useState(false)
  const online = gateway.linkState.isOnline || gateway.isDemo
  const ask = thread.computerAsk
  if (!ask) return null
  const agentName = contact.name

  /** Hands control back if you have it, then tells the Bot to carry on. A hand back that fails sends nothing: the Bot couldn't use its computer yet. */
  const finish = async () => {
    setIsFinishing(true)
    try {
      if (screen?.control === 'you') {
        await screen.handBack()
        if (screen.control === 'you') return
      }
      thread.finishComputerAsk()
    } finally {
      setIsFinishing(false)
    }
  }

  return (
    // The panel it opens in is its surface.
    <section aria-label={`${agentName} needs you at its computer`} className="flex flex-col">
      <CardHeader icon={Monitor} title={`${agentName} needs you at its computer`}>
        <CardNote>{ask.why}</CardNote>
        {screen?.problem && (
          <p role="alert" className="text-[13px] leading-5 text-danger">
            {screen.problem}
          </p>
        )}
      </CardHeader>
      {still && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => navigation.openScreen('computer')} className="mx-3.5 mb-3 w-fit cursor-pointer rounded-xl transition-opacity duration-100 hover:opacity-90">
          <ScreenStillPicture still={still} height={132} />
        </button>
      )}
      <CardActions
        divided
        start={
          <CardButton onClick={() => thread.skipComputerAsk()} aria-description={`Puts this away. Nothing is sent to ${agentName}.`}>
            Skip
          </CardButton>
        }
      >
        {/* Says what it does: it sends a message, which starts a reply. */}
        <CardButton
          tone="soft"
          disabled={isFinishing || (!thread.canSend && !thread.isDemo) || !online}
          onClick={() => void finish()}
          aria-description="Hands the computer back if you have it, and sends “I’m done on your computer. Please carry on.”"
        >
          {isFinishing && <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          Tell {agentName} to Carry On
        </CardButton>
        <CardButton tone="primary" onClick={() => navigation.openScreen('computer')} aria-description={`Shows ${agentName}’s screen live, where you can take over`}>
          Open Screen
        </CardButton>
      </CardActions>
      {!online && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
    </section>
  )
}

/**
 * What “Allow in this chat” let through, so a wider allow isn't forgotten once its card has gone.
 * See All opens the chat's approval settings. There's no Turn off: Hermes has no call to take a session
 * approval back, so Hide only puts this away, and that page can bring it back.
 */
export function AllowedInChat({ commands, hide, open }: { commands: readonly string[]; hide: () => void; open: () => void }) {
  return (
    <div className="flex flex-col">
      <CardHeader icon={ShieldCheck} tinted={false} title="Allowed in this chat">
        <CardNote>Commands like these run without asking until the chat starts over.</CardNote>
      </CardHeader>
      <ul>
        {commands.map((command) => (
          <li key={command} dir="ltr" className="card-part px-3.5 py-2 text-left font-mono text-[12.5px] leading-5 [overflow-wrap:anywhere] text-ink select-text">
            {command}
          </li>
        ))}
      </ul>
      <CardActions divided>
        <CardButton onClick={hide} aria-description="Hides this. What you allowed stays allowed, and listed.">
          Hide
        </CardButton>
        <CardButton tone="soft" onClick={open}>
          See All You’ve Allowed
        </CardButton>
      </CardActions>
    </div>
  )
}

/** Simple shows no commands, so neither does this. */
const showsAllowedLine = ({ thread }: ComposerAccessoryProps) => chatPreferences.advancedView && thread.allowedInChat.length > 0 && !thread.hidesAllowedLine

function AllowedInChatBar(props: ComposerAccessoryProps) {
  // Follows a change of view at once.
  useChatPreferences()
  const shell = useShell()
  const { thread, gateway, contact } = props
  if (!showsAllowedLine(props)) return null
  return <AllowedInChat commands={thread.allowedInChat} hide={() => thread.hideAllowedInChat()} open={() => showApprovalSettings(shell, gateway, contact.id)} />
}

registerAboveComposer({
  id: 'computerAsk',
  order: -10,
  shows: ({ thread }) => thread.computerAsk !== null,
  watch: (props) => <ComputerReadiness {...props} />,
  render: (props) => <ComputerAskCard {...props} />
})
registerAboveComposer({ id: 'allowed', order: 60, shows: showsAllowedLine, render: (props) => <AllowedInChatBar {...props} /> })
