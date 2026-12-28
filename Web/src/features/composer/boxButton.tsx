/**
 * The message box's round buttons (`RoundButton` in UsualUI/Thread/MessageBox.swift, without the
 * glass): +, the mic, ✕, Stop and Queue as quiet grey discs, all one size on one line. By touch each
 * takes a 44 px press, whatever its size (`composer-press`).
 */
import type { ComponentProps } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export const roundButton =
  'composer-press relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40'

/** The grey disc. */
export const discButton = cn(roundButton, 'composer-disc')

export function BoxButton({
  label,
  tip,
  size,
  filled = false,
  className,
  children,
  ...props
}: ComponentProps<'button'> & {
  label: string
  tip?: string
  size: number
  /** In ink, for what's recording: the one thing to press. */
  filled?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          {...props}
          className={cn(filled ? cn(roundButton, 'bg-primary text-primary-foreground') : discButton, className)}
          style={{ width: size, height: size }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}
