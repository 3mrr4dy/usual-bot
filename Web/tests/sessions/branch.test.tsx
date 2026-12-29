// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { branchContext, branchTitle } from '@/features/sessionWorkspace/branchContext'
import { BranchSheet } from '@/features/sessionWorkspace/SessionBranch'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import type { WorkspaceRow } from '@/model/chat/workspace'

const items = (...contents: Content[]): TranscriptItem[] => contents.map((content, id) => ({ id, content, rowId: null, reactions: [], date: null }))
const user = (text: string): Content => ({ kind: 'user', text })
const bot = (text: string): Content => ({ kind: 'assistant', text })
const from: WorkspaceRow = { id: '@work:a', storedId: 'a', title: 'رحلة', preview: '', updatedAt: 0, pinned: false, archived: false, running: false, profile: 'work' }

describe('the words a branch starts with', () => {
  it('ends at the chosen message and leaves tool output out', () => {
    const all = items(user('First'), { kind: 'activity', steps: [{ id: '1', name: 'terminal', context: 'TOOL', state: 'done' }] }, { kind: 'output', text: 'OUTPUT' }, bot('Second'), user('LATER'))
    const made = branchContext(all, all[3])!
    expect(made).toMatchObject({ count: 2, isCut: false, endsBefore: false })
    expect(made.text).toContain('Me:\n> First\n\nAssistant:\n> Second')
    expect(made.text).not.toMatch(/TOOL|OUTPUT|LATER/)
  })

  it('always has the chosen message, however long the session, and says it is cut', () => {
    const all = items(...Array.from({ length: 30 }, (_, index) => user(`message ${index} ${'x'.repeat(2_000)}`)))
    const made = branchContext(all, all[20])!
    expect(made.text).toContain('message 20')
    expect(made.text).not.toContain('message 21')
    expect(made.isCut).toBe(true)
  })

  it('refuses a message that is gone, and says when the chosen one has no words', () => {
    const all = items(user('Hi'), user('@file:/tmp/a.txt'))
    expect(branchContext(all, { ...all[0], id: 99 })).toBeNull()
    expect(branchContext(all, all[1])).toMatchObject({ count: 1, endsBefore: true })
  })

  it('names branches apart without nesting the suffix', () => {
    expect(branchTitle('رحلة', [])).toBe('رحلة (branch)')
    expect(branchTitle('رحلة (branch)', ['رحلة (branch)'])).toBe('رحلة (branch 2)')
  })
})

describe('the sheet', () => {
  let root: Root
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.body.appendChild(document.createElement('div')))
  })
  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
  })
  const button = () => [...document.querySelectorAll('button')].find((item) => item.textContent === 'Open New Session')!

  it('keeps your edit when the session cannot start, and starts one per press', async () => {
    const all = items(user('Hello'))
    const close = vi.fn()
    const onBranch = vi.fn<(row: WorkspaceRow, text: string) => Promise<string | null>>().mockResolvedValueOnce('Reconnect first.').mockResolvedValueOnce(null)
    const sheet: ReactNode = <BranchSheet from={from} context={branchContext(all, all[0])} onBranch={onBranch} close={close} />
    await act(async () => root.render(sheet))
    const field = document.querySelector('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Edited')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      button().click()
      button().click()
    })
    expect(onBranch).toHaveBeenCalledOnce()
    expect(onBranch).toHaveBeenCalledWith(from, 'Edited\n')
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Reconnect first.')
    expect(field.value).toBe('Edited')
    expect(close).not.toHaveBeenCalled()
    await act(async () => button().click())
    expect(close).toHaveBeenCalledOnce()
  })
})
