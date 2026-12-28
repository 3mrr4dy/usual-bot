/**
 * A Bot's drawn face: a shape and a colour, picked from two small grids. New Bot and Edit Profile
 * share it. The faces are the avatar's own (`AgentAvatar`), so what you pick is what the Bot wears.
 */
import { RadioGroup } from 'radix-ui'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { formNames } from '@/components/avatar/glyphShape'
import { cn } from '@/lib/utils'
import type { BotLook } from '@/model/roster/botMetaWrite'

/** A Bot's colour is its own data, as `agentColors` are, not a theme token. */
export const lookColors = [
  { name: 'Coral', tint: '#FF6161' },
  { name: 'Amber', tint: '#FFA724' },
  { name: 'Green', tint: '#2EBD85' },
  { name: 'Teal', tint: '#1FB8B0' },
  { name: 'Blue', tint: '#24AEF5' },
  { name: 'Indigo', tint: '#7580FF' },
  { name: 'Violet', tint: '#A06BFF' },
  { name: 'Pink', tint: '#F2659F' },
  { name: 'Sand', tint: '#C08A5E' },
  { name: 'Grey', tint: '#9A9A9F' }
] as const

const any = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]

/** A face for a Bot being made, so it isn't always the same one that greets you. */
export function anyLook(): Required<BotLook> {
  return { shape: any(formNames), tint: any(lookColors).tint }
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const choice =
  'relative grid h-11 cursor-pointer place-items-center rounded-xl outline-none transition-[background-color,scale] duration-150 hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 disabled:cursor-default disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none'

/** `shape` and `tint` are what the Bot shows now; `showsShapes` is off while a picture covers the shape. */
export function LookPicker({
  shape,
  tint,
  onChange,
  showsShapes = true,
  disabled = false
}: {
  shape: string
  tint: string
  onChange: (look: BotLook) => void
  showsShapes?: boolean
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
      {showsShapes && (
        <RadioGroup.Root
          aria-label="Shape"
          value={shape}
          onValueChange={(next) => onChange({ shape: next })}
          disabled={disabled}
          orientation="horizontal"
          className="grid grid-cols-7"
        >
          {formNames.map((name) => (
            <RadioGroup.Item key={name} value={name} aria-label={upper(name)} className={cn(choice, 'data-[state=checked]:bg-selection')}>
              <AgentAvatar contact={{ id: name, kind: 'agent', activity: 'idle', details: undefined, tint, shape: name }} picture={null} size={30} showsStatus={false} />
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      )}
      {showsShapes && <span className="mx-1 h-px bg-border" aria-hidden="true" />}
      <RadioGroup.Root
        aria-label="Colour"
        value={tint.toUpperCase()}
        onValueChange={(next) => onChange({ tint: next })}
        disabled={disabled}
        orientation="horizontal"
        className="grid grid-cols-10 pointer-coarse:grid-cols-5"
      >
        {lookColors.map((color) => (
          <RadioGroup.Item key={color.tint} value={color.tint} aria-label={color.name} className={cn(choice, 'group h-9 pointer-coarse:h-11 hover:bg-transparent')}>
            <span
              className="size-5 rounded-full ring-offset-2 ring-offset-surface group-hover:ring-2 group-hover:ring-ink/25 group-data-[state=checked]:ring-2 group-data-[state=checked]:ring-ink"
              style={{ backgroundColor: color.tint }}
              aria-hidden="true"
            />
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  )
}
