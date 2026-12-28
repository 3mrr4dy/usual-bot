import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import "./surfaces.css"

/** A short wait before the first one; moving on to a neighbour shows its own at once. */
function TooltipProvider({
  delayDuration = 350,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/**
 * Focus shows a tooltip only when it came from the keyboard. Closing a menu or dialog hands focus
 * back to its button, and after a tap or a click that isn't a question about what the button does.
 */
function TooltipTrigger({
  onFocus,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event)
        // Radix leaves the tooltip shut when this was prevented; focus itself can't be.
        if (!byKeyboard(event.currentTarget)) event.preventDefault()
      }}
      {...props}
    />
  )
}

function byKeyboard(element: Element): boolean {
  try {
    return element.matches(":focus-visible") && !window.matchMedia?.("(hover: none)").matches
  } catch {
    // An older browser, or jsdom, without :focus-visible.
    return true
  }
}

function TooltipContent({
  className,
  sideOffset = 8,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "ui-surface ui-pop pointer-events-none z-50 w-fit max-w-[min(18rem,calc(100vw-1rem))] origin-(--radix-tooltip-content-transform-origin) rounded-[10px] bg-popover px-2.5 py-1.5 text-[13px] leading-[18px] text-balance text-popover-foreground",
          className
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
