/** What New Bot and Restore Bot share: a labelled field with what's wrong beside it, what was said, and two wide buttons. */
import { LoaderCircle } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { longestBotName } from '@/model/bots/editing'

export function BotField({ id, label, optional = false, children }: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-1 text-[13px] text-secondary-ink">
        {label}
        {optional && <span className="opacity-70"> (optional)</span>}
      </label>
      {children}
    </div>
  )
}

/** Another way in, under the buttons. */
export const quietLink = 'h-9 px-1 text-[13px] font-normal text-secondary-ink hover:text-ink pointer-coarse:h-11'

export const botFieldClass = 'rounded-xl bg-surface px-3.5 shadow-none'

/** The name, with why it can't be used under it once something is typed. */
export function BotNameField({ id, name, problem, emptyIsWrong = false, onName, ...props }: { id: string; name: string; problem: string | null; /** A Bot that has a name can't lose it. */ emptyIsWrong?: boolean; onName: (name: string) => void } & Omit<ComponentProps<'input'>, 'id' | 'name' | 'value' | 'onChange' | 'ref'>) {
  const wrong = name !== '' || emptyIsWrong ? problem : null
  return (
    <BotField id={id} label="Name">
      <Input
        id={id}
        dir="auto"
        className={`h-11 ${botFieldClass}`}
        value={name}
        placeholder="Name your Bot"
        autoComplete="off"
        maxLength={longestBotName + 20}
        aria-invalid={wrong !== null}
        aria-describedby={`${id}-note`}
        onChange={(event) => onName(event.target.value)}
        {...props}
      />
      <p id={`${id}-note`} role="status" className="px-1 text-[12.5px] leading-snug text-danger empty:hidden">
        {wrong}
      </p>
    </BotField>
  )
}

/** Side by side, half the width each. While it works, the main one says so. */
export function BotFormActions({ cancel, action, busy = null, enabled }: { cancel?: { title: string; perform: () => void } | null; action: string; busy?: string | null; enabled: boolean }) {
  return (
    <div className="flex gap-2.5">
      {cancel && (
        <Button type="button" variant="secondary" className="h-11 flex-1 rounded-full text-[14px]" onClick={cancel.perform} disabled={busy !== null}>
          {cancel.title}
        </Button>
      )}
      <Button type="submit" className="h-11 flex-1 rounded-full text-[14px]" disabled={!enabled}>
        {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
        <span role={busy ? 'status' : undefined}>{busy ?? action}</span>
      </Button>
    </div>
  )
}
