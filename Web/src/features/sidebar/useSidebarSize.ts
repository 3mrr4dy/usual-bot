/**
 * The sidebar's width on a wide page, from UsualUI/RootView.swift (`ContactsSplitView`'s
 * `sidebarWidth`, `measureRoom`, `toggleSidebar`): as wide as you left it, the rail when the window
 * leaves the chat (and an open side panel) too little room, and ⌃⌘S between the two.
 */
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { SidebarWidthControl } from '@/features/sidebar/Sidebar'
import { expandedWidth, fits, isRail, minListWidth, shownWidth, storedListWidth, storedWidth, storeListWidth, storeWidth, toggledWidth } from '@/features/sidebar/sidebarWidth'

export function useWindowWidth(): number {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('resize', listener)
      return () => window.removeEventListener('resize', listener)
    },
    () => window.innerWidth,
    () => 0
  )
}

export function useSidebarSize(panelWidth: number): SidebarWidthControl & { toggle(): void } {
  const windowWidth = useWindowWidth()
  const [stored, setStored] = useState(storedWidth)
  const [list, setList] = useState(storedListWidth)
  const [dragging, setDragging] = useState<number | null>(null)
  const width = shownWidth(stored, dragging, windowWidth, panelWidth)
  const rail = isRail(width)
  // Expand does something only when the window has room for the list beside the chat.
  const expanded = expandedWidth(list, windowWidth, panelWidth)
  const canLeaveRail = fits(windowWidth, expanded, panelWidth)

  const settle = useCallback((next: number) => {
    storeWidth(next)
    setStored(next)
    if (next < minListWidth) return
    storeListWidth(next)
    setList(next)
  }, [])
  const toggle = useCallback(() => {
    if (rail && !canLeaveRail) return
    const next = toggledWidth(rail, expanded)
    // Not `settle`: the list's own width stays what you dragged it to.
    storeListWidth(list)
    storeWidth(next)
    setStored(next)
  }, [rail, canLeaveRail, expanded, list])

  return useMemo(
    () => ({ width, isRail: rail, canLeaveRail: rail && canLeaveRail, isDragging: dragging !== null, drag: setDragging, settle, toggle }),
    [width, rail, canLeaveRail, dragging, settle, toggle]
  )
}
