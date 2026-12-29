/** One look for every list that floats: dropdown and context menus, their submenus, selects and the lists in popovers. */

export const menuSurface =
  "ui-surface ui-pop z-50 min-w-40 max-w-[min(20rem,calc(100vw-1rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-(--float-radius) bg-popover p-(--float-pad) text-popover-foreground outline-hidden"

export const menuRow =
  "relative flex min-h-[34px] cursor-default items-center gap-2.5 rounded-(--float-row-radius) px-2.5 py-1 text-sm leading-5 outline-hidden select-none transition-[background-color] duration-100 ease-out focus:bg-accent focus:duration-0 focus:text-accent-foreground active:opacity-80 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground"

export const menuDanger =
  "data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/15 data-[variant=destructive]:*:[svg]:text-destructive!"

/** A row in a list that keeps a column for its check mark. */
export const menuInset = "ps-9"

export const menuCheck =
  "pointer-events-none absolute start-2.5 flex size-4 items-center justify-center [&_svg]:text-current!"

export const menuLabel =
  "px-2.5 pt-2 pb-1 text-[12.5px] leading-4 font-medium text-muted-foreground"

export const menuSeparator = "mx-2.5 my-1.5 h-px bg-border"

export const menuShortcut =
  "ms-auto ps-6 text-[12.5px] text-muted-foreground tabular-nums"

/** From the window's edges, so a menu's corner and shadow are never cut off. */
export const edgeGap = 8

/**
 * Beside its row a submenu needs room for two menus. A phone has none, so there it lies over its
 * menu, a little in from its edge. Read as the submenu opens, when its own menu is the last one drawn.
 */
export function submenuOffset(): number {
  if (typeof document === "undefined" || window.innerWidth >= 480) return 4
  const menus = document.querySelectorAll<HTMLElement>('[role="menu"][data-state="open"]')
  const parent = menus[menus.length - 1]
  return parent ? 28 - parent.offsetWidth : 4
}
