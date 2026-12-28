// @vitest-environment jsdom
/** The sidebar's saved width through Collapse and Expand (src/features/sidebar/useSidebarSize.ts). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSidebarSize } from '@/features/sidebar/useSidebarSize'
import { storeWidth } from '@/features/sidebar/sidebarWidth'

let root: Root
let size: ReturnType<typeof useSidebarSize>

function Probe() {
  size = useSidebarSize(0)
  return null
}

function open() {
  root = createRoot(document.createElement('div'))
  act(() => root.render(<Probe />))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // Keep the same store across mounts, even on Node builds with Web Storage disabled.
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key)
  })
  window.innerWidth = 1200
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

it('keeps the saved width through a collapse and a reload', () => {
  storeWidth(340)
  open()
  expect(size.width).toBe(340)
  act(() => size.toggle())
  expect(size.width).toBe(88)
  act(() => root.unmount())

  open()
  expect(size.width).toBe(88)
  act(() => size.toggle())
  expect(size.width).toBe(340)
})

it('leaves the saved width alone when the window has no room to expand', () => {
  storeWidth(340)
  window.innerWidth = 500
  open()
  expect(size).toMatchObject({ width: 88, canLeaveRail: false })
  act(() => size.toggle())
  act(() => {
    window.innerWidth = 1200
    window.dispatchEvent(new Event('resize'))
  })
  expect(size.width).toBe(340)
})
