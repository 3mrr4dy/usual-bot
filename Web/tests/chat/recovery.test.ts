/** A message whose answer was lost, and a reply that ended without one: kept, looked for, and never sent again by itself. */
import { afterEach, describe, expect, it } from 'vitest'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))
const answered = [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }]
const chat = (display_messages: unknown[], more = {}) => ({ session_id: 'local-chat', running: false, display_messages, pending: [], ...more })

/** Sent, then the answer never came. */
async function unanswered(text = 'Book it') {
  const opened = await openChat(chat(answered))
  gateways.push(opened.gateway)
  const kept: QueuedMessage[][] = []
  opened.thread.context.outboxChanged = (outbox) => kept.push(outbox)
  opened.thread.send(text)
  // Kept before the gateway has said anything.
  expect(kept.at(-1)).toMatchObject([{ text, outbox: 'confirming' }])
  expect(opened.thread.undelivered).toEqual([])
  const { submission_id } = await opened.gateway.answer(1, 'prompt.submit', undefined, { code: -32000, message: 'timed out' })
  await until(() => opened.thread.undelivered.length === 1, 'the message to be unconfirmed')
  return { ...opened, kept, id: submission_id as string }
}

async function reload(opened: Awaited<ReturnType<typeof unanswered>>, result: unknown) {
  opened.thread.checkDeliveries()
  await opened.gateway.answer(2, 'session.resume', result)
  await until(() => opened.thread.isAttached, 'the chat to attach again')
  await new Promise((resolve) => setTimeout(resolve, 10))
}
const submits = (gateway: ScriptedGateway) => gateway.sent.filter((frame) => frame.method === 'prompt.submit').length

describe('a message with no answer', () => {
  it('is let go once the gateway takes it', async () => {
    const opened = await openChat(chat(answered))
    gateways.push(opened.gateway)
    opened.thread.send('Book it')
    await opened.gateway.answer(1, 'prompt.submit', { status: 'started' })
    await until(() => opened.thread.deliveries.length === 0, 'the message to settle')
  })

  it('stays, unsent, when the chat loads without it', async () => {
    const opened = await unanswered()
    await reload(opened, chat(answered))
    expect(opened.thread.undelivered).toMatchObject([{ text: 'Book it' }])
    expect(submits(opened.gateway)).toBe(1)
  })

  it('goes when the history has its ID, or the gateway lists it as waiting', async () => {
    const stored = await unanswered()
    await reload(stored, chat([...answered, { role: 'user', text: 'Book it', display_metadata: { submission_id: stored.id } }], { running: true }))
    expect(stored.thread.undelivered).toEqual([])
    const listed = await unanswered()
    await reload(listed, chat(answered, { pending: [{ input_id: listed.id, text: 'Book it', status: 'queued' }] }))
    expect(listed.thread.undelivered).toEqual([])
    expect(submits(listed.gateway)).toBe(1)
  })

  it('isn’t taken for an earlier message with the same words', async () => {
    const opened = await unanswered('Hi')
    await reload(opened, chat(answered))
    expect(opened.thread.undelivered).toHaveLength(1)
    const arrived = await unanswered('Hi')
    await reload(arrived, chat([...answered, { role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Again' }]))
    expect(arrived.thread.undelivered).toEqual([])
  })

  it('comes back after a reload as unconfirmed, never as waiting to send', async () => {
    const opened = await openChat(chat(answered))
    gateways.push(opened.gateway)
    opened.thread.restoreOutbox([{ id: 'x', text: 'Book it', isHeld: false, outbox: 'confirming', copies: 1 }])
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(opened.thread.outbox).toEqual([])
    expect(opened.thread.undelivered).toMatchObject([{ id: 'x' }])
    expect(submits(opened.gateway)).toBe(0)
  })
})

describe('a reply that didn’t finish', () => {
  const missing = async (messages: unknown[], more = {}) => {
    const opened = await openChat(chat(messages, more))
    gateways.push(opened.gateway)
    return opened.thread
  }
  it('is noticed when the chat stops at your message or at work', async () => {
    expect((await missing([...answered, { role: 'user', text: 'And?' }])).replyIsMissing).toBe(true)
    expect((await missing([{ role: 'user', text: 'Go' }, { role: 'tool', name: 'terminal', context: 'ls' }])).replyIsMissing).toBe(true)
  })
  it('isn’t claimed for an answered, silent, stopped or running turn', async () => {
    expect((await missing(answered)).replyIsMissing).toBe(false)
    expect((await missing([{ role: 'user', text: 'FYI' }, { role: 'assistant', text: 'NO_REPLY' }])).replyIsMissing).toBe(false)
    expect((await missing([{ role: 'user', text: 'Go' }, { role: 'assistant', text: 'Half', display_metadata: { interrupted: true } }])).replyIsMissing).toBe(false)
    expect((await missing([{ role: 'user', text: 'Go' }], { running: true })).replyIsMissing).toBe(false)
  })
})
