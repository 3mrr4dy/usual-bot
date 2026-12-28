/**
 * Port of UsualUI/Thread/SecretCard.swift and VaultCard.swift.
 *
 * The gateway asking for a secret or a sudo password, or the Bot needing a master password, a
 * login or a one-time code for the Hermes vault, typed into a masked field in the chat. Everything
 * the gateway sends shows as plain text, and what you type stays only until you answer: it goes
 * when you answer, skip, or leave the chat (the card unmounts).
 */
import { KeyRound, Lock, TriangleAlert } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { UnencryptedConsent } from '@/features/profile/ProfileParts'
import { cn } from '@/lib/utils'
import type { SecretPrompt, VaultPrompt } from '@/model/chat/prompts'
import { CardButton, CardCode, CardHeader, CardNote, CardOffline, CardSurface } from '@/features/thread/cards/Card'

/** A field in a card's last row, with its buttons beside it, or under it in a narrow one. 16 px on a phone, or Safari zooms in on it. */
const fieldRow = 'flex flex-wrap items-center gap-x-1 gap-y-1.5 px-2.5'
const fieldLook = 'h-9 min-w-0 flex-[1_1_11rem] rounded-full border-0 bg-ink/6 px-3.5 text-[14px] shadow-none max-sm:text-[16px] md:text-[14px] pointer-coarse:h-11 dark:bg-ink/6'

/** The card's heading. */
export function secretTitle(prompt: SecretPrompt, agentName: string): string {
  return prompt.prompt.kind === 'secret' ? `${agentName} needs a secret` : `${agentName} needs your sudo password`
}

export function SecretCard({ prompt, agentName, isUnencrypted, disabled = false, onAnswer, onSkip }: { prompt: SecretPrompt; agentName: string; isUnencrypted: boolean; /** Offline: nothing can be sent or skipped, and what's typed stays. */ disabled?: boolean; onAnswer: (value: string) => void; onSkip: () => void }) {
  const [value, setValue] = useState('')
  const field = useId()
  const kind = prompt.prompt
  const showsCode = kind.kind === 'secret' || kind.command !== ''
  const send = () => {
    if (disabled || value === '') return
    const entered = value
    setValue('')
    onAnswer(entered)
  }
  return (
    <CardSurface label={secretTitle(prompt, agentName)}>
      <CardHeader icon={kind.kind === 'secret' ? KeyRound : Lock} title={secretTitle(prompt, agentName)}>
        {kind.kind === 'secret' && kind.message && <CardNote className="text-ink">{kind.message}</CardNote>}
        {kind.kind === 'secret' && kind.help && <CardNote>{kind.help}</CardNote>}
      </CardHeader>
      {kind.kind === 'secret' ? <CardCode>{kind.name}</CardCode> : kind.command && <CardCode>{kind.command}</CardCode>}
      <form
        className={showsCode ? 'card-part pt-2.5' : undefined}
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <label htmlFor={field} className="sr-only">
          {kind.kind === 'secret' ? 'Secret' : 'Password'}
        </label>
        {isUnencrypted && (
          <p className="flex items-start gap-2 px-3.5 pb-2 text-[12.5px] leading-[18px] text-needs-you-ink">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            This gateway uses plain http, so others on your network could read what you send.
          </p>
        )}
        {disabled && <CardOffline />}
        <div className={cn(fieldRow, 'pb-2.5')}>
          <Input id={field} type="password" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder={kind.kind === 'secret' ? 'Secret' : 'Password'} value={value} onChange={(event) => setValue(event.target.value)} className={fieldLook} />
          <FieldActions>
            <CardButton
              disabled={disabled}
              onClick={() => {
                setValue('')
                onSkip()
              }}
            >
              Skip
            </CardButton>
            <CardButton tone="primary" type="submit" disabled={disabled || value === ''}>
              {isUnencrypted ? 'Send Unencrypted' : 'Send'}
            </CardButton>
          </FieldActions>
        </div>
      </form>
    </CardSurface>
  )
}

const FieldActions = ({ children }: { children: ReactNode }) => <div className="ms-auto flex items-center gap-1.5">{children}</div>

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
      <CardHeader icon={Lock} title={vaultTitle(prompt, agentName)}>
        <CardNote>{vaultNote(prompt, agentName)}</CardNote>
      </CardHeader>
      {site && <CardCode>{site}</CardCode>}
      <form
        className={site ? 'card-part pt-2.5' : undefined}
        onSubmit={(event) => {
          event.preventDefault()
          if (canSend && onAnswer(secret, isLogin ? identifier : null, allows)) clear()
        }}
      >
        {isUnencrypted && (
          <div className="px-2.5 pb-2.5">
            <UnencryptedConsent allowed={allows} onChange={setAllows} />
          </div>
        )}
        {disabled && <CardOffline />}
        {isLogin && (
          <div className={cn(fieldRow, 'pb-2')}>
            <label htmlFor={`${ids}-user`} className="sr-only">
              Email or username
            </label>
            <Input id={`${ids}-user`} autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="Email or username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} className={fieldLook} />
          </div>
        )}
        <div className={cn(fieldRow, 'pb-2.5')}>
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
          <FieldActions>
            <CardButton
              disabled={disabled}
              onClick={() => {
                clear()
                onSkip()
              }}
            >
              {kind === 'unlock' ? 'Keep Locked' : 'Skip'}
            </CardButton>
            <CardButton tone="primary" type="submit" disabled={!canSend}>
              Send
            </CardButton>
          </FieldActions>
        </div>
      </form>
    </CardSurface>
  )
}
