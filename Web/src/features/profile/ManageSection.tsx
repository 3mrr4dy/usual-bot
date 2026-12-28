/**
 * The profile's last rows, for the Bot as a whole: Back Up…, Hide Bot and Delete Bot…, the one that
 * can't be undone at the end. Back Up… is UsualUI/Profile/BackUpSection.swift: Hermes packs the Bot
 * into one file and the browser downloads it. Shown only where the gateway can (Hermes 1.0).
 */
import { Archive, EyeOff, LoaderCircle, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { backUpBot, botBackups, saveFile } from '@/model/bots/backups'
import { type Contact, isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { askBotEdit, hide } from '@/features/profile/BotEditing'
import { ProfileButton, ProfileSection } from '@/features/profile/ProfileParts'

type Outcome = { kind: 'saved'; filename: string } | { kind: 'failed'; problem: string }

export function ManageSection({ gateway, contact, removed }: { gateway: GatewayModel; contact: Contact; removed: () => void }) {
  const backups = useModel(botBackups(gateway))
  const online = gateway.linkState.kind === 'online'
  const [packing, setPacking] = useState<AbortController | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  useEffect(() => {
    if (online) void backups.check()
  }, [backups, online])
  // Closing the profile stops a backup still being made.
  useEffect(() => () => packing?.abort(), [packing])
  const unavailable = gateway.botEditingUnavailable
  const start = async () => {
    const controller = new AbortController()
    setOutcome(null)
    setPacking(controller)
    try {
      const { file, filename } = await backUpBot(gateway, contact, controller.signal)
      if (controller.signal.aborted) return
      saveFile(file, filename)
      setOutcome({ kind: 'saved', filename })
    } catch (error) {
      if (controller.signal.aborted) return
      setOutcome({ kind: 'failed', problem: `The backup wasn’t made. ${describeError(error)}` })
    } finally {
      setPacking((current) => (current === controller ? null : current))
    }
  }
  // What the backup holds stays in the row's description: the page says only what just happened, or why it can't.
  const footer =
    outcome?.kind === 'saved' ? `Downloaded “${outcome.filename}”.` : outcome?.kind === 'failed' ? <span className="text-danger">{outcome.problem}</span> : unavailable
  const holds = isMainBot(contact) ? 'Its settings, memory, skills and routines, without keys or chats' : 'Its settings, memory, skills, routines and chats, without keys'
  return (
    <ProfileSection footer={<span aria-live="polite">{footer}</span>}>
      {!backups.support.canBackUp ? null : packing ? (
        <div className="flex min-h-10 items-center gap-3 px-3.5 text-[14px] text-secondary-ink pointer-coarse:min-h-11" role="status">
          <LoaderCircle className="size-[17px] animate-spin" strokeWidth={1.75} aria-hidden="true" />
          <span className="flex-1">Making a backup…</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-mr-2 rounded-full pointer-coarse:h-11"
            onClick={() => {
              packing.abort()
              setPacking(null)
            }}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <ProfileButton icon={Archive} disabled={unavailable !== null || !online} aria-description={`Saves ${contact.name} to one file. ${holds}`} title={holds} onClick={() => void start()}>
          Back Up…
        </ProfileButton>
      )}
      <ProfileButton icon={EyeOff} disabled={unavailable !== null} aria-description="It keeps working, and comes back from Settings, General" title="It keeps working, and comes back from Settings › General" onClick={() => hide(gateway, contact, removed)}>
        Hide Bot
      </ProfileButton>
      {gateway.canDeleteBot(contact) && (
        <ProfileButton icon={Trash2} destructive disabled={unavailable !== null} onClick={() => askBotEdit({ kind: 'delete', gateway, contact, removed })}>
          Delete Bot…
        </ProfileButton>
      )}
    </ProfileSection>
  )
}
