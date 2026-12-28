/**
 * Port of the sidebar's widths in UsualUI/RootView.swift (`ContactsSplitView`): the list as wide as
 * you left it, from the rail's 87 px to 380 px, folding to the rail when the window leaves the chat
 * too little room. The width is this browser's own.
 */
import { local } from '@/lib/storage'

/** The rail: room around its avatars. */
export const railWidth = 87
/** Narrower than this, the list's names and previews don't fit. */
export const minListWidth = 220
export const fullWidth = 250
export const maxWidth = 380
/** The chat keeps at least this much; a narrower window folds the list to the rail. */
export const chatMinWidth = 360

const key = 'sidebarWidth'
/** The list's width while it's collapsed, for Expand Sidebar to go back to. */
const listKey = 'sidebarListWidth'

export function storedWidth(): number {
  const value = Number(local.get(key))
  return Number.isFinite(value) && value > 0 ? value : fullWidth
}

export function storeWidth(width: number) {
  local.set(key, String(Math.round(width)))
}

/** The width you last gave the list, whether or not it shows now. */
export function storedListWidth(): number {
  const list = Number(local.get(listKey))
  if (list >= minListWidth) return Math.min(list, maxWidth)
  const width = storedWidth()
  return width >= minListWidth ? Math.min(width, maxWidth) : fullWidth
}

export function storeListWidth(width: number) {
  local.set(listKey, String(Math.round(width)))
}

/** The width you chose: the rail when you left it narrower than a list fits. */
export function wantedWidth(stored: number, dragging: number | null): number {
  if (dragging !== null) return dragging
  return stored < minListWidth ? railWidth : Math.min(stored, maxWidth)
}

/** Whether the window leaves the chat its least width beside a list `list` wide and a side panel. */
export function fits(windowWidth: number, list: number, panel: number): boolean {
  return windowWidth === 0 || windowWidth - list - panel >= chatMinWidth
}

/** The width the sidebar shows at: the wanted one, or the rail when the window is too narrow for it. */
export function shownWidth(stored: number, dragging: number | null, windowWidth: number, panel: number): number {
  const wanted = wantedWidth(stored, dragging)
  return dragging === null && !fits(windowWidth, wanted, panel) ? railWidth : wanted
}

export function isRail(width: number): boolean {
  return width < minListWidth
}

/**
 * A drag in progress. Between the rail and the narrowest list there's no width that suits either, so
 * the edge holds at the list's least and lets go halfway: it's always one or the other, and letting
 * go of the pointer changes nothing.
 */
export function dragged(start: number, delta: number): number {
  const wanted = start + delta
  if (wanted >= minListWidth) return Math.min(wanted, maxWidth)
  return wanted > (railWidth + minListWidth) / 2 ? minListWidth : railWidth
}

/** The width Expand Sidebar opens the list to: your own, or the usual one where the window has no room for yours. */
export function expandedWidth(list: number, windowWidth: number, panel: number): number {
  return fits(windowWidth, list, panel) ? list : Math.min(list, fullWidth)
}

/** Collapse or Expand Sidebar (⌃⌘S). */
export function toggledWidth(currentlyRail: boolean, expanded: number = fullWidth): number {
  return currentlyRail ? expanded : railWidth
}
