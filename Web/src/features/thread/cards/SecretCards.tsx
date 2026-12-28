/**
 * Port of UsualUI/Thread/SecretCard.swift and VaultCard.swift.
 *
 * The gateway asking for a secret or a sudo password, or the Bot needing a master password, a
 * login or a one-time code for the Hermes vault, typed into a masked field in the chat. Everything
 * the gateway sends shows as plain text, and what you type stays only until you answer: it goes
 * when you answer, skip, or leave the chat (the card unmounts).
 */
import { KeyRound, Lock, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { UnencryptedConsent } from '@/features/profile/ProfileParts'
import { textDirection } from '@/lib/bidi'
import type { SecretPrompt, VaultPrompt } from '@/model/chat/prompts'
import { CardActions, CardButton, CardCode, CardNote, CardStatus, CardSurface, CardTitle } from '@/features/thread/cards/Card'

const fieldLook = 'h-10 rounded-[12px] bg-pane shadow-none dark:bg-pane'

/** The card's heading. */
export function secretTitle(prompt: SecretPrompt, agentName: string): string {
  return prompt.prompt.kind === 'secret' ? `${agentName} needs a secret` : `${agentName} needs your sudo password`
}

export function SecretCard({ prompt, agentName, isUnencrypted, disabled = false, onAnswer, onSkip }: { prompt: SecretPrompt; agentName: string; isUnencrypted: boolean; /** Offline: nothing can be sent or skipped, and what's typed stays. */ disabled?: boolean; onAnswer: (value: string) => void; onSkip: () => void }) {
  const [value, setValue] = useState('')
  const field = useId()
  const kind = prompt.prompt
  const send = () => {
    if (disabled || value === '') return
    const entered = value
    setValue('')
    onAnswer(entered)
  }
  return (
    <CardSurface label={secretTitle(prompt, agentName)}>
      <CardTitle icon={kind.kind === 'secret' ? KeyRound : Lock}>{secretTitle(prompt, agentName)}</CardTitle>
      {kind.kind === 'secret' ? (
        <>
          {kind.message && <p dir={textDirection(kind.message)} className="text-[14px] leading-[1.45] text-ink">{kind.message}</p>}
          {kind.help && <CardNote>{kind.help}</CardNote>}
          <CardCode>{kind.name}</CardCode>
        </>
      ) : (
        kind.command && <CardCode>{kind.command}</CardCode>
      )}
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <label htmlFor={field} className="sr-only">
          {kind.kind === 'secret' ? 'Secret' : 'Password'}
        </label>
        <Input id={field} type="password" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder={kind.kind === 'secret' ? 'Secret' : 'Password'} value={value} onChange={(event) => setValue(event.target.value)} className={fieldLook} />
        {isUnencrypted && (
          <p className="flex items-start gap-2 text-[12.5px] text-needs-you-ink">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            This gateway uses plain http, so others on your network could read what you send.
          </p>
        )}
        {disabled && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
        <CardActions>
          <CardButton
            disabled={disabled}
            onClick={() => {
              setValue('')
              onSkip()
            }}
          >
            Skip
          </CardButton>
          <CardButton prominent type="submit" disabled={disabled || value === ''}>
            {isUnencrypted ? 'Send Unencrypted' : 'Send'}
          </CardButton>
        </CardActions>
      </form>
    </CardSurface>
  )
}

function vaultTitle(prompt: VaultPrompt, agentName: string): string {
  switch (prompt.prompt.kind) {
    case 'unlock':
      return `${agentName} needs ${prompt.prompt.displayName} unlocked`
    case 'saveLogin':
      return `${agentName} needs a login to save`
    case 'code':
      return `${agentName} needs a one-time code`
  }
}

function vaultNote(prompt: VaultPrompt, agentName: string): string {
  switch (prompt.prompt.kind) {
    case 'unlock':
      return `It stays unlocked for this session. ${agentName} never sees the master password.`
    case 'saveLogin':
      return `It’s saved in the vault and filled in here. ${agentName} never sees the password.`
    case 'code':
      return prompt.prompt.hint ?? 'The code you got by phone, email or app goes straight into the page.'
  }
}

/** Shown in full, so you can check the address before you type anything for it. */
function vaultSite(prompt: VaultPrompt): string | null {
  if (prompt.prompt.kind === 'saveLogin') return prompt.prompt.origin
  if (prompt.prompt.kind === 'code') return prompt.prompt.site ?? null
  return null
}

/** What you type goes to the vault or the page, not to the Bot's model. Withdrawing the prompt takes this card, and with it what you typed, away. */
export function VaultCard({
  prompt,
  agentName,
  isUnencrypted,
  disabled = false,
  onAnswer,
  onSkip
}: {
  prompt: VaultPrompt
  agentName: string
  isUnencrypted: boolean
  /** Offline: nothing can be sent or skipped, and what's typed stays. */
  disabled?: boolean
  /** Sends the secret, the identifier for a login, and your say-so on an unencrypted address; `false` when it didn't go. */
  onAnswer: (secret: string, identifier: string | null, allowingUnencrypted: boolean) => boolean
  onSkip: () => void
}) {
  const [identifier, setIdentifier] = useState('')
  const [secret, setSecret] = useState('')
  const [allows, setAllows] = useState(false)
  const ids = useId()
  const kind = prompt.prompt.kind
  const isLogin = kind === 'saveLogin'
  const canSend = !disabled && secret !== '' && (!isLogin || identifier !== '') && (!isUnencrypted || allows)
  const site = vaultSite(prompt)
  const clear = () => {
    setIdentifier('')
    setSecret('')
    setAllows(false)
  }
  const secretLabel = kind === 'unlock' ? 'Master password' : kind === 'code' ? 'Code' : 'Password'
  return (
    <CardSurface label={vaultTitle(prompt, agentName)}>
      <CardTitle icon={Lock}>{vaultTitle(prompt, agentName)}</CardTitle>
      {site && <CardCode>{site}</CardCode>}
      <CardNote>{vaultNote(prompt, agentName)}</CardNote>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSend && onAnswer(secret, isLogin ? identifier : null, allows)) clear()
        }}
      >
        {isLogin && (
          <>
            <label htmlFor={`${ids}-user`} className="sr-only">
              Email or username
            </label>
            <Input id={`${ids}-user`} autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="Email or username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} className={fieldLook} />
          </>
        )}
        <label htmlFor={`${ids}-secret`} className="sr-only">
          {secretLabel}
        </label>
        <Input
          id={`${ids}-secret`}
          type="password"
          autoComplete={kind === 'code' ? 'one-time-code' : 'off'}
          inputMode={kind === 'code' ? 'numeric' : undefined}
          spellCheck={false}
          placeholder={secretLabel}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          className={fieldLook}
        />
        {isUnencrypted && <UnencryptedConsent allowed={allows} onChange={setAllows} />}
        {disabled && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
        <CardActions>
          <CardButton
            disabled={disabled}
            onClick={() => {
              clear()
              onSkip()
            }}
          >
            {kind === 'unlock' ? 'Keep Locked' : 'Skip'}
          </CardButton>
          <CardButton prominent type="submit" disabled={!canSend}>
            Send
          </CardButton>
        </CardActions>
      </form>
    </CardSurface>
  )
}
