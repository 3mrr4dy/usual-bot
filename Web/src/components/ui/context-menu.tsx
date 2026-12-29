import * as React from "react"
import { cn } from "@/lib/utils"
import { CheckIcon, ChevronRightIcon } from "lucide-react"
import { ContextMenu as ContextMenuPrimitive } from "radix-ui"

import "./surfaces.css"
import { SubmenuLevel, useSubmenu } from "@/components/ui/submenu"

import {
  edgeGap,
  menuCheck,
  menuDanger,
  menuInset,
  menuLabel,
  menuRow,
  menuSeparator,
  menuShortcut,
  menuSurface,
  submenuOffset,
} from "@/components/ui/menuLook"

function ContextMenu({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />
}

function ContextMenuTrigger({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return (
    <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />
  )
}

function ContextMenuGroup({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Group>) {
  return (
    <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />
  )
}

function ContextMenuPortal({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Portal>) {
  return (
    <ContextMenuPrimitive.Portal data-slot="context-menu-portal" {...props} />
  )
}

function ContextMenuSub({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Sub>) {
  const { level, open, change } = useSubmenu(props)
  return (
    <SubmenuLevel value={level}>
      <ContextMenuPrimitive.Sub data-slot="context-menu-sub" {...props} open={open} onOpenChange={change} />
    </SubmenuLevel>
  )
}

function ContextMenuRadioGroup({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.RadioGroup>) {
  return (
    <ContextMenuPrimitive.RadioGroup
      data-slot="context-menu-radio-group"
      {...props}
    />
  )
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubTrigger> & {
  inset?: boolean
}) {
  const level = React.useContext(SubmenuLevel)
  return (
    <ContextMenuPrimitive.SubTrigger
      ref={level?.trigger}
      data-slot="context-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        menuRow,
        "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground",
        inset && menuInset,
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ms-auto -me-0.5 size-4 rtl:-scale-x-100" aria-hidden="true" />
    </ContextMenuPrimitive.SubTrigger>
  )
}

/** In a portal of its own, so its menu's scrolling can't cut it off. */
function ContextMenuSubContent(props: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuSubSurface {...props} />
    </ContextMenuPrimitive.Portal>
  )
}

/** Drawn only once the submenu opens, when `submenuOffset` can see the menu it belongs to. */
function ContextMenuSubSurface({
  className,
  collisionPadding = edgeGap,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  const [sideOffset] = React.useState(submenuOffset)
  const level = React.useContext(SubmenuLevel)
  return (
    <ContextMenuPrimitive.SubContent
      onEscapeKeyDown={level?.back}
      data-slot="context-menu-sub-content"
      sideOffset={sideOffset}
      // Its first row in line with the row that opened it.
      alignOffset={-6}
      collisionPadding={collisionPadding}
      className={cn(
        menuSurface,
        "max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)",
        className
      )}
      {...props}
    />
  )
}

function ContextMenuContent({
  className,
  collisionPadding = edgeGap,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  // On a phone the menu can open under the finger that held for it: lifting that finger mustn't press an item.
  const pressed = React.useRef(false)
  const opened = React.useCallback(() => {
    pressed.current = false
  }, [])
  const ignoreLift = (event: React.PointerEvent | React.MouseEvent) => {
    if (!pressed.current && (event.nativeEvent as PointerEvent).pointerType === "touch") event.stopPropagation()
  }
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        ref={opened}
        onPointerDownCapture={() => {
          pressed.current = true
        }}
        onPointerUpCapture={ignoreLift}
        onClickCapture={ignoreLift}
        data-slot="context-menu-content"
        collisionPadding={collisionPadding}
        className={cn(
          menuSurface,
          "max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)",
          className
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(menuRow, menuDanger, inset && menuInset, className)}
      {...props}
    />
  )
}

function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      className={cn(menuRow, menuInset, className)}
      checked={checked}
      {...props}
    >
      <span className={menuCheck}>
        <ContextMenuPrimitive.ItemIndicator>
          <CheckIcon />
        </ContextMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.RadioItem>) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      className={cn(menuRow, menuInset, className)}
      {...props}
    >
      <span className={menuCheck}>
        <ContextMenuPrimitive.ItemIndicator>
          <CheckIcon />
        </ContextMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Label> & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.Label
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn(menuLabel, inset && menuInset, className)}
      {...props}
    />
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn(menuSeparator, className)}
      {...props}
    />
  )
}

function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(menuShortcut, className)}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
}
