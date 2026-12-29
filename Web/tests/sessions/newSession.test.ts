// @vitest-environment jsdom
/** What sending the first message does on the gateway. The page around it: newSessionPage.test.tsx. */
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { GatewayRPCError } from '@/gateway/channel'
import { newSessionDraft, sendFirstMessage } from '@/model/chat/newSession'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

const models: GatewayModel[] = []
afterEach(() => {
  for (const model of models.splice(0)) model.stop()
  localStorage.clear()
})

function setup() {
  const link = new FakeLink()
  const model = new GatewayModel({
    summary: { id: 'g', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link, http: fakeHTTP({}), sharedStore: fakeSharedStore()
  })
  models.push(model)
  link.set('online', null)
  link.answers['session.create'] = () => ({ session_id: 'live', stored_session_id: 'fresh' })
  link.answers['prompt.submit'] = () => ({})
  const params = (method: string) => link.sent.filter((call) => call.method === method).map((call) => call.params)
  return { link, model, space: workspaceOf(model), params }
}

it('asks the gateway for nothing until there are words, then makes one session and sends them once', async () => {
  const { link, model, space, params } = setup()
  const draft = newSessionDraft(model)
  expect(await sendFirstMessage(model)).toBeNull()
  draft.setText(' \n\t ')
  expect(await sendFirstMessage(model)).toBeNull()
  draft.setText('مواعيد التجديد')
  model.drafts.save()
  expect([link.sent, space.rows]).toEqual([[], []])
  expect(await Promise.all([sendFirstMessage(model), sendFirstMessage(model)])).toEqual([{ id: 'fresh' }, null])
  expect(params('session.create')).toEqual([expect.objectContaining({ profile: 'default', hidden: false, idempotency_key: expect.any(String) })])
  await vi.waitFor(() => expect(params('prompt.submit')).toEqual([expect.objectContaining({ session_id: 'live', text: 'مواعيد التجديد' })]))
  expect(draft.text).toBe('')
  expect(await sendFirstMessage(model)).toBeNull()
  expect(space.rows.map((row) => row.id)).toEqual(['fresh'])
  // The next one is a start of its own.
  link.answers['session.create'] = () => ({ session_id: 'live-2', stored_session_id: 'second' })
  draft.setText('Another')
  expect(await sendFirstMessage(model)).toEqual({ id: 'second' })
  expect(new Set(params('session.create').map((call) => call.idempotency_key)).size).toBe(2)
})

it('keeps the message through a failure, and trying again asks for the same session', async () => {
  const { link, model, space, params } = setup()
  const draft = newSessionDraft(model)
  draft.setText('Keep me')
  link.set('offline', null)
  expect(await sendFirstMessage(model)).toMatchObject({ problem: expect.stringContaining('Reconnect') })
  link.set('online', null)
  link.answers['session.create'] = () => { throw new Error('request timed out') }
  expect(await sendFirstMessage(model)).toHaveProperty('problem')
  expect([draft.text, space.rows, params('prompt.submit')]).toEqual(['Keep me', [], []])
  // It was made after all, and the list has read it since.
  link.answers['session.list'] = () => ({ sessions: [{ id: 'fresh', source: 'tui' }] })
  await space.refresh()
  link.answers['session.create'] = () => ({ session_id: 'live', stored_session_id: 'fresh' })
  expect(await sendFirstMessage(model)).toEqual({ id: 'fresh' })
  expect(new Set(params('session.create').map((call) => call.idempotency_key)).size).toBe(1)
  expect([draft.text, space.rows.length]).toEqual(['', 1])
  await vi.waitFor(() => expect(params('prompt.submit')).toHaveLength(1))
})

it('stops asking for a session that is gone', async () => {
  const { link, model, params } = setup()
  newSessionDraft(model).setText('Hello')
  link.answers['session.create'] = () => { throw new GatewayRPCError(4040, 'Gone', 'not_found') }
  await sendFirstMessage(model)
  await sendFirstMessage(model)
  expect(new Set(params('session.create').map((call) => call.idempotency_key)).size).toBe(2)
})

it('keeps a draft per profile, sends it on its own, and never clears words written since', async () => {
  const { link, model, space, params } = setup()
  model.contacts = [makeContact({ id: 'atlas', name: 'Atlas', details: { profile: 'work' } })]
  newSessionDraft(model).setText('Default words')
  space.chooseProfile('work')
  const draft = newSessionDraft(model)
  expect(draft.text).toBe('')
  draft.setText('Work words')
  let answer!: (value: unknown) => void
  link.answers['session.create'] = () => new Promise((resolve) => { answer = resolve })
  const sending = sendFirstMessage(model)
  draft.setText('Work words, and more')
  answer({ session_id: 'live', stored_session_id: 'fresh' })
  expect(await sending).toEqual({ id: '@work:fresh' })
  expect(params('session.create')[0].profile).toBe('work')
  expect(draft.text).toBe('Work words, and more')
  expect(newSessionDraft(model, 'default').text).toBe('Default words')
})

it('makes no session for a command that would send nothing', async () => {
  const { link, model } = setup()
  newSessionDraft(model).setText('/new')
  expect(await sendFirstMessage(model)).toMatchObject({ problem: expect.stringContaining('/new') })
  expect(link.sent).toEqual([])
  expect(newSessionDraft(model).text).toBe('/new')
})

it('leaves the words in the session’s own box when it can’t take them yet', async () => {
  const { model } = setup()
  newSessionDraft(model).setText('Wait')
  const thread = vi.spyOn(model, 'thread').mockReturnValue({ canSend: false, isDemo: false, needsOpening: false, attachOpened: () => undefined } as never)
  expect(await sendFirstMessage(model)).toEqual({ id: 'fresh' })
  thread.mockRestore()
  expect([model.drafts.text(sessionContact('fresh')), newSessionDraft(model).text]).toEqual(['Wait', ''])
})
