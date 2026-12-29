// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ShellProvider, type ShellUI } from '@/features/shell/ShellContext'
import { EarlierChatReader, type OlderMessages } from '@/features/thread/EarlierChatReader'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
})

const earlier = { id: 'old', endedAt: Date.UTC(2026, 11, 8), startedAt: null, preview: null }
const said = (id: number, text: string): TranscriptItem => ({ id, content: { kind: 'assistant', text }, rowId: null, reactions: [], date: null })
let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView = vi.fn()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})
const show = (items: TranscriptItem[], older: OlderMessages | null, query: string) =>
  act(async () => root.render(<ShellProvider value={{ isPhone: false } as ShellUI}><TooltipProvider><EarlierChatReader earlier={earlier} transcript={{ items, isCut: true }} botName="Atlas" accent="red" title={null} initialQuery={query} older={older} /></TooltipProvider></ShellProvider>))
const older = (patch: Partial<OlderMessages> = {}): OlderMessages => ({ hasMore: true, loading: false, problem: null, load: vi.fn(), ...patch })
const button = (name: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === name)

it('keeps Find on the same message when older matches arrive above it', async () => {
  await show([said(5, 'trip one'), said(6, 'trip two')], older(), 'trip')
  expect(document.body.textContent).toContain('1 of 2')
  await show([said(-1, 'older trip'), said(5, 'trip one'), said(6, 'trip two')], older(), 'trip')
  expect(document.body.textContent).toContain('2 of 3')
  expect(document.querySelector('[aria-current=true]')?.textContent).toContain('trip one')
})

it('says how to look further back when nothing matches yet, and loads only when asked', async () => {
  const more = older()
  await show([said(5, 'hello')], more, 'trip')
  expect(document.body.textContent).toContain('No matches in the messages loaded so far')
  expect(more.load).not.toHaveBeenCalled()
  act(() => button('Load Older Messages')!.click())
  expect(more.load).toHaveBeenCalledOnce()
})

it('ignores presses while loading, and offers a failed page again beside why', async () => {
  const busy = older({ loading: true })
  await show([said(5, 'hello')], busy, '')
  act(() => button('Loading older messages…')!.click())
  expect(busy.load).not.toHaveBeenCalled()
  const failed = older({ problem: 'Couldn’t load older messages: offline' })
  await show([said(5, 'hello')], failed, '')
  expect(document.querySelector('[role=alert]')?.textContent).toContain('offline')
  act(() => button('Try Again')!.click())
  expect(failed.load).toHaveBeenCalledOnce()
})
