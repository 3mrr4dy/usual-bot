// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { composerState } from '@/features/composer/composerState'
import { showContinueSession } from '@/features/sessions/ContinueSession'
import { addContextToDraft, contextLimits, proseOf, sessionContext, withoutSecrets } from '@/features/sessions/sessionContext'
import type { ShellUI } from '@/features/shell/ShellContext'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

const earlier = { id: 'old', endedAt: Date.UTC(2026, 11, 8, 14, 5), startedAt: null, preview: null }
const items = (...contents: Content[]): TranscriptItem[] => contents.map((content, id) => ({ id, content, rowId: null, reactions: [], date: null }))
const user = (text: string): Content => ({ kind: 'user', text })
const bot = (text: string): Content => ({ kind: 'assistant', text })
const make = (contents: Content[], isCut = false) => sessionContext({ items: items(...contents), isCut }, 'Atlas', earlier, 'en-GB')

function demo() {
  const gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  gateway.start()
  const contact = gateway.contact('atlas')!
  return { gateway, contact, thread: gateway.thread('atlas'), chat: chatKeeps(gateway).earlier('atlas')[0] }
}

describe('the words carried over', () => {
  it('keeps only what you and the Bot said, in order', () => {
    const made = make([
      user('First'),
      { kind: 'activity', steps: [{ id: '1', name: 'terminal', context: 'TOOL', state: 'done' }] },
      { kind: 'approvals', answers: [] },
      { kind: 'notice', text: 'NOTICE' },
      { kind: 'output', text: 'OUTPUT' },
      { kind: 'botMessage', from: 'Ops', text: 'OTHER', isNote: false },
      bot('Second')
    ])
    expect(made.messages).toEqual([{ speaker: 'you', text: 'First' }, { speaker: 'bot', text: 'Second' }])
    expect(made.text).toContain('Me:\n> First\n\nAtlas:\n> Second')
    expect(made.text).not.toMatch(/TOOL|NOTICE|OUTPUT|OTHER/)
    expect(made.isCut).toBe(false)
  })

  it('keeps the newest messages within the limits', () => {
    const many = make(Array.from({ length: 20 }, (_, index) => user(`message ${index}`)))
    expect(many.messages.map((message) => message.text)).toEqual(Array.from({ length: contextLimits.messages }, (_, index) => `message ${index + 8}`))
    expect(many.isCut).toBe(true)
    const long = make(Array.from({ length: 10 }, () => bot('😀'.repeat(2_000))))
    expect(long.text.length).toBeLessThan(contextLimits.total + 500)
    expect(long.text).not.toMatch(/\p{Surrogate}/u)
    expect(long.isCut).toBe(true)
  })

  it('is empty when nothing was said', () => {
    expect(make([{ kind: 'notice', text: 'Stopped' }]).text).toBe('')
  })

  it.each([
    ['Hermes’s own context', 'Hi\n\n<memory-context>\nPRIVATE\n</memory-context>', 'Hi'],
    ['attached file contents', 'Read it\n\n--- Attached Context ---\n\nPRIVATE', 'Read it'],
    ['a file sent along', 'Look\n@file:/tmp/a.txt', 'Look'],
    ['reasoning', '<think>PRIVATE</think>Answer', 'Answer'],
    ['invisible characters', 'a\u200bb\u202ec\u{e0041}', 'abc'],
    ['a voice or media line', 'Here\nMEDIA:/tmp/a.png', 'Here'],
    ['code', 'Before\n```sh\nrm -rf x\n```\nAfter', 'Before\n[code left out]\nAfter'],
    ['code that never closes', 'Before\n```sh\nrm\n\nx', 'Before\n[code left out]'],
    ['references Hermes would expand', 'See @file:notes.md and @url:https://example.com', 'See file:notes.md and url:https://example.com'],
    ['Persian joiners', 'می\u200cخواهم', 'می\u200cخواهم']
  ])('handles %s', (_, source, shown) => {
    expect(proseOf(source)).toBe(shown)
  })

  it.each(['password: hunter2', 'API_KEY=abc123', 'my password is hunter2', 'Bearer abcdefghijkl', 'sk-proj-abcdefghijklmnop', 'https://me:hunter2@example.com', '-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----'])('removes the secret in %j', (source) => {
    expect(withoutSecrets(source)).toContain('[secret removed]')
    expect(withoutSecrets(source)).not.toMatch(/hunter2|abc123|abcdefgh/)
  })
})

describe('adding it to the message box', () => {
  it('goes after the draft, and leaves quotes, files and the chat alone', async () => {
    const { gateway, contact, thread, chat } = demo()
    const quotes = [{ author: 'Atlas', excerpt: 'x', lines: ['x'], note: '' }]
    gateway.drafts.setText('atlas', 'My draft')
    gateway.drafts.setQuotes('atlas', quotes)
    const before = thread.state.items.length
    const queued = thread.queue.length
    const focus = composerState(gateway.id, 'atlas').focusRequests
    await addContextToDraft(gateway, contact, thread, chat, 'Context')
    expect(gateway.drafts.text('atlas')).toBe('My draft\n\nContext')
    expect(gateway.drafts.quotes('atlas')).toEqual(quotes)
    expect(composerState(gateway.id, 'atlas').focusRequests).toBe(focus + 1)
    expect(thread.state.items).toHaveLength(before)
    expect(thread.queue).toHaveLength(queued)
  })

  it('refuses while a message is being edited, and keeps the edit', async () => {
    const { gateway, contact, thread, chat } = demo()
    const composer = composerState(gateway.id, 'atlas')
    composer.startEditing(gateway.drafts, thread.lastSent!)
    const editing = composer.editText
    await expect(addContextToDraft(gateway, contact, thread, chat, 'Context')).rejects.toThrow('editing a message')
    expect(composer.editText).toBe(editing)
    expect(gateway.drafts.text('atlas')).not.toContain('Context')
    composer.leave()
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

  it('shows the words to edit, and adds them only when you say so', async () => {
    const { gateway, contact, thread, chat } = demo()
    gateway.drafts.setText('atlas', 'My draft')
    const close = vi.fn()
    let sheet: ReactNode = null
    showContinueSession({ showDialog: (render) => (sheet = render(close)) } as ShellUI, gateway, contact, thread, chat)
    await act(async () => root.render(sheet))
    const field = document.querySelector('textarea')!
    expect(field.value).toContain('When would we outgrow it?')
    expect(gateway.drafts.text('atlas')).toBe('My draft')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Edited words')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent === 'Add to Message Box')!
    await act(async () => button.click())
    expect(gateway.drafts.text('atlas')).toBe('My draft\n\nEdited words')
    expect(close).toHaveBeenCalledOnce()
  })
})
