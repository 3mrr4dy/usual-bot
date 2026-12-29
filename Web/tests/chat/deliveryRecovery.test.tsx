// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { composerState } from '@/features/composer/composerState'
import { DeliveryRecovery } from '@/features/thread/DeliveryRecovery'

let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})
const press = (name: string) => act(() => [...document.querySelectorAll('button')].find((item) => item.textContent === name)!.click())

it('puts the words before your draft without sending, and keeps them while you edit another message', () => {
  const gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  gateway.start()
  const contact = gateway.contact('atlas')!
  const thread = gateway.thread('atlas')
  const said = thread.state.items.length
  thread.deliveries = [{ id: 'lost', text: 'Book it', isHeld: false, outbox: 'unconfirmed' }]
  gateway.drafts.setText('atlas', 'My draft')
  act(() => root.render(<DeliveryRecovery gateway={gateway} contact={contact} thread={thread} />))
  const composer = composerState(gateway.id, 'atlas')
  composer.startEditing(gateway.drafts, thread.lastSent!)
  press('Put in Message Box')
  expect(thread.undelivered).toHaveLength(1)
  composer.leave()
  gateway.drafts.setText('atlas', 'My draft')
  press('Put in Message Box')
  expect(gateway.drafts.text('atlas')).toBe('Book it\n\nMy draft')
  expect(thread.undelivered).toEqual([])
  expect(thread.state.items).toHaveLength(said)
  gateway.stop()
})
