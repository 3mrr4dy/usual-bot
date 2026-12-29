/**
 * When a Bot asks before it runs something risky: in one chat, and in all of its chats. Letting more
 * run without you asks first and says what that means; asking more often happens at once.
 */
import { useEffect, useId, useState } from 'react'
import { announce } from '@/components/announce'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ProfileFailure, ProfileLoading, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { allowsMore, type ApprovalSetting, chatApproval, type ChatApproval, profileApproval, type ProfileApproval } from '@/model/chat/approvalModes'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'

interface Choice<Value extends string> {
  value: Value
  title: string
  detail: string
}

interface Question {
  title: string
  message: string
  verb: string
}

interface ModeProps {
  gateway: GatewayModel
  contact: Contact
  online: boolean
}

function ModeSection<Value extends string>({
  setting,
  online,
  title,
  footer,
  choices,
  questionFor
}: {
  setting: ApprovalSetting<Value>
  online: boolean
  title: string
  footer: string
  choices: ReadonlyArray<Choice<Value>>
  /** What to ask before choosing `value`, or `null` when it only makes the Bot ask more. */
  questionFor: (value: Value) => Question | null
}) {
  const [asking, setAsking] = useState<Value | null>(null)
  const id = useId()
  const question = asking === null ? null : questionFor(asking)

  const choose = (value: Value) => {
    void setting.set(value).then((changed) => {
      if (changed) announce(`${title}: ${choices.find((choice) => choice.value === value)?.title}`)
    })
  }

  return (
    <ProfileSection title={title} footer={footer}>
      {setting.phase === 'loading' && (online ? <ProfileLoading label="Checking when it asks" /> : <ProfileNote>This shows once the gateway is back.</ProfileNote>)}
      {setting.phase === 'unavailable' && <ProfileNote>This gateway can’t show or change this from here.</ProfileNote>}
      {setting.phase === 'failed' && <ProfileFailure message={setting.failure ?? ''} retry={() => setting.refresh()} />}
      {setting.phase === 'ready' && (
        <RadioGroup
          aria-label={title}
          aria-busy={setting.isBusy}
          value={setting.value}
          disabled={!online}
          onValueChange={(next) => {
            const value = next as Value
            if (setting.isBusy) return
            if (questionFor(value)) setAsking(value)
            else choose(value)
          }}
          className="gap-0"
        >
          {choices.map(({ value, title: name, detail }) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 px-3.5 py-2.5 has-disabled:cursor-default [&+&]:border-t [&+&]:border-border">
              <RadioGroupItem value={value} aria-labelledby={`${id}-${value}`} aria-describedby={`${id}-${value}-detail`} className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span id={`${id}-${value}`} className="text-[14px] text-ink">
                  {name}
                </span>
                <span id={`${id}-${value}-detail`} className="text-[12.5px] leading-snug text-secondary-ink">
                  {detail}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      )}
      {setting.phase === 'ready' && !online && <ProfileNote>This can be changed once the gateway is back.</ProfileNote>}
      {setting.phase === 'ready' && setting.failure && <ProfileNote>Couldn’t check just now. This is what the gateway last said.</ProfileNote>}
      {setting.problem && <ProfileNote tone="danger">{setting.problem}</ProfileNote>}
      <Confirm
        open={question !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={question?.title ?? ''}
        message={question?.message ?? ''}
        verb={question?.verb ?? ''}
        onConfirm={() => {
          if (asking !== null && online) choose(asking)
          setAsking(null)
        }}
      />
    </ProfileSection>
  )
}

/** This chat only: ask, or run without asking. */
export function ChatApprovalSection({ gateway, contact, online }: ModeProps) {
  const setting = useModel(chatApproval(gateway, contact))
  const profile = useModel(profileApproval(gateway, contact))
  const session = useThread(contact.id)?.sessionId ?? null
  const name = contact.name
  useEffect(() => {
    if (online) void setting.refresh()
  }, [setting, online, session])

  if (!gateway.isDemo && online && session === null) {
    return (
      <ProfileSection title="Asking in This Chat">
        <ProfileNote>This shows once the chat has opened.</ProfileNote>
      </ProfileSection>
    )
  }
  const choices: Array<Choice<ChatApproval>> = [
    { value: 'off', title: 'Ask as usual', detail: `Follows how often ${name} asks, below.` },
    { value: 'on', title: 'Run without asking', detail: 'Risky commands run at once, in this chat only.' }
  ]
  return (
    <ModeSection
      // An open question is about the session it was asked in.
      key={session}
      setting={setting}
      online={online}
      title="Asking in This Chat"
      footer={profile.value === 'off' ? `${name} is set not to ask in any chat, below, so this chat doesn’t ask either way.` : 'Other chats aren’t changed. A card already waiting still needs your answer.'}
      choices={choices}
      questionFor={(value) =>
        value === 'on'
          ? {
              title: 'Run everything in this chat without asking?',
              message: `${name} will run commands here that you’d normally be asked about, including ones that delete files or change your system. Choose Ask as usual to follow the profile again. Other chats are unchanged.`,
              verb: 'Run Without Asking'
            }
          : null
      }
    />
  )
}

const profileQuestions = (name: string): Record<ProfileApproval, Question | null> => ({
  manual: null,
  smart: {
    title: `Let a model decide when ${name} asks?`,
    message: `Hermes will send each risky command to a model, which can allow it without you. It can get one wrong. This covers all of ${name}’s chats.`,
    verb: 'Use Smart'
  },
  off: {
    title: `Stop ${name} from asking in every chat?`,
    message: `${name} will run commands without asking in all of its chats, including ones that delete files or change your system. To stop the questions in one chat only, use that chat’s setting instead.`,
    verb: 'Never Ask'
  }
})

/** The whole profile: always ask, let a model decide, or never ask. */
export function ProfileApprovalSection({ gateway, contact, online }: ModeProps) {
  const setting = useModel(profileApproval(gateway, contact))
  const name = contact.name
  useEffect(() => {
    if (online) void setting.refresh()
  }, [setting, online])
  const choices: Array<Choice<ProfileApproval>> = [
    { value: 'manual', title: 'Always ask', detail: 'You decide on each risky command.' },
    { value: 'smart', title: 'Smart', detail: 'A model checks each one first, and asks you when it isn’t sure.' },
    { value: 'off', title: 'Never ask', detail: 'Risky commands run at once, in every chat.' }
  ]
  return (
    <ModeSection
      key={profileOf(contact)}
      setting={setting}
      online={online}
      title={`How Often ${name} Asks`}
      footer={`For all of ${name}’s chats, except ones set to run without asking.`}
      choices={choices}
      questionFor={(value) => (allowsMore(value, setting.value) ? profileQuestions(name)[value] : null)}
    />
  )
}
