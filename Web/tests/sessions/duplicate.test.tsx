// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DuplicateSheet } from '@/features/sessionWorkspace/DuplicateSession'
import { sessionMenu } from '@/features/sessionWorkspace/SessionSidebar'
import { GatewayRPCError } from '@/gateway/channel'
import { copyBlock, copySession, copyTitle } from '@/model/chat/sessionCopy'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

const models: GatewayModel[] = []
const parent = '@work:alpha'
const child = '@work:copy'
let stored: Record<string, unknown>[]
let live: Record<string, unknown>[]
beforeEach(() => {
  stored = [{ source: 'cli', id: 'alpha', title: 'رحلة', message_count: 12 }, { source: 'tui', id: 'empty', title: 'Named', message_count: 0 }]
  live = [{ source: 'tui', id: 'unsaved', title: 'Only live', message_count: 2 }]
})
afterEach(() => {
  for (const model of models.splice(0)) model.stop()
  localStorage.clear()
  document.body.replaceChildren()
})

async function open() {
  const link = new FakeLink()
  const model = new GatewayModel({
    summary: { id: 'g', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link, http: fakeHTTP({}), sharedStore: fakeSharedStore()
  })
  models.push(model)
  link.set('online', null)
  model.contacts = [makeContact({ id: 'atlas', name: 'Atlas', chatId: 'bot-chat', details: { profile: 'work' } })]
  link.answers['session.list'] = ({ profile, scope }) => ({ sessions: profile === 'work' ? (scope === 'live' ? live : stored) : [] })
  link.answers['session.branch_stored'] = () => ({ session_id: 'runtime', stored_session_id: 'copy', message_count: 12, messages_omitted: true, info: {} })
  const space = workspaceOf(model)
  await space.refresh()
  const row = (id: string) => space.rows.find((item) => item.id === id)!
  const copies = () => link.sent.filter((call) => call.method === 'session.branch_stored').map((call) => call.params)
  return { link, model, space, row, copies }
}

it('copies the stored session on its profile, sends nothing, and leaves the original and its draft', async () => {
  const { link, model, space, row, copies } = await open()
  model.drafts.setText(sessionContact(parent), 'مسودة')
  const [first, second] = await Promise.all([copySession(model, parent), copySession(model, parent)])
  expect([first, second]).toEqual([{ id: child }, { id: child }])
  expect(copies()).toEqual([{ profile: 'work', parent_session_id: 'alpha', source: 'tui', idempotency_key: expect.stringMatching(/^usual-bot-copy-/) }])
  expect(link.sent.some((call) => ['session.create', 'prompt.submit'].includes(call.method))).toBe(false)
  expect(row(child)).toMatchObject({ profile: 'work', title: 'رحلة (copy)', draft: false, running: false })
  expect(row(parent)).toMatchObject({ title: 'رحلة', draft: true })
  expect(model.drafts.text(sessionContact(parent))).toBe('مسودة')
  // Kept until the gateway lists it, and opened by its own stored ID.
  await space.refresh()
  link.answers['session.resume'] = () => ({ session_id: 'runtime', stored_session_id: 'copy' })
  space.attach(child)
  await vi.waitFor(() => expect(link.sent.find((call) => call.method === 'session.resume')?.params).toEqual({ profile: 'work', session_id: 'copy' }))
  // Asked for again after a clear answer, it's another copy.
  await copySession(model, parent)
  expect(new Set(copies().map((call) => call.idempotency_key)).size).toBe(2)
})

it('keeps one key through a lost answer and a reload, and takes a new one once the history grew', async () => {
  const lost = () => { throw new Error('request timed out') }
  const first = await open()
  first.link.answers['session.branch_stored'] = lost
  expect(await copySession(first.model, parent)).toMatchObject({ problem: expect.stringContaining('won’t make a second one') })
  const again = await open()
  // The copy was made after all, and the list already has it.
  stored.push({ source: 'tui', id: 'copy', title: '', preview: 'x', message_count: 12 })
  await again.space.refresh()
  const answer = again.link.answers['session.branch_stored']
  again.link.answers['session.branch_stored'] = lost
  await copySession(again.model, parent)
  expect(again.copies()[0].idempotency_key).toBe(first.copies()[0].idempotency_key)
  stored[0].message_count = 14
  await again.space.refresh()
  again.link.answers['session.branch_stored'] = answer
  expect(await copySession(again.model, parent)).toEqual({ id: child })
  expect(again.copies()[1].idempotency_key).not.toBe(first.copies()[0].idempotency_key)
  expect(again.space.rows.filter((item) => item.id === child)).toHaveLength(1)
})

it('offers nothing for empty or unsaved sessions, and waits for running ones', async () => {
  const { model, space, row, copies } = await open()
  expect(['@work:empty', '@work:unsaved'].map((id) => copyBlock(model, row(id)))).toEqual([null, null])
  expect(copyBlock(model, row(parent))).toBe('')
  // Started from another app since the list was read.
  live.push({ source: 'cli', id: 'alpha', running: true })
  expect(await copySession(model, parent)).toMatchObject({ problem: expect.stringContaining('working') })
  await space.refresh()
  const run = vi.fn()
  const actions = { rename: run, pin: run, archive: run }
  const item = sessionMenu(row(parent), { ...actions, duplicate: { blocked: copyBlock(model, row(parent))!, run } }).find((entry) => 'label' in entry && entry.label === 'Duplicate session…')
  expect(item).toMatchObject({ disabled: true, detail: 'Available when it’s done working' })
  for (const id of ['@work:empty', '@work:unsaved', parent, 'unknown']) expect(await copySession(model, id)).toHaveProperty('problem')
  expect(copies()).toEqual([])
})

it('never makes an empty session in place of a copy', async () => {
  const { link, model, space, row, copies } = await open()
  const before = space.rows.length
  for (const answer of [{ stored_session_id: 'alpha', message_count: 12 }, { stored_session_id: 'copy', message_count: 0 }, { stored_session_id: 'bot-chat', message_count: 12 }, {}]) {
    link.answers['session.branch_stored'] = () => answer
    expect(await copySession(model, parent)).toHaveProperty('problem')
  }
  link.answers['session.branch_stored'] = () => { throw new GatewayRPCError(-32601, 'method not found') }
  expect(await copySession(model, parent)).toMatchObject({ problem: expect.stringContaining('Update Hermes') })
  expect(copyBlock(model, row(parent))).toBe('Needs a newer Hermes')
  await copySession(model, parent)
  expect(copies()).toHaveLength(5)
  expect(space.rows).toHaveLength(before)
  expect(link.sent.some((call) => call.method === 'session.create')).toBe(false)
})

it('numbers copies, and the sheet copies once a press and stays open with what went wrong', async () => {
  expect(copyTitle('رحلة (copy)', ['رحلة (copy)'])).toBe('رحلة (copy 2)')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { row } = await open()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const onDuplicate = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce('Offline.').mockResolvedValueOnce(null)
  const close = vi.fn()
  await act(async () => root.render(<DuplicateSheet row={row(parent)} onDuplicate={onDuplicate} close={close} />))
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === name)!
  expect(document.body.textContent).toContain('including code and tool results')
  await act(async () => {
    button('Duplicate').click()
    button('Duplicate').click()
  })
  expect(onDuplicate).toHaveBeenCalledOnce()
  expect(document.querySelector('[role=alert]')?.textContent).toBe('Offline.')
  expect(close).not.toHaveBeenCalled()
  await act(async () => button('Try Again').click())
  expect(close).toHaveBeenCalledOnce()
  act(() => root.unmount())
  vi.unstubAllGlobals()
})
