// @vitest-environment jsdom
/** Choosing when a Bot asks: letting more run asks first; asking more often happens at once. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ChatApprovalSection, ProfileApprovalSection } from '@/features/profile/ApprovalModeSections'
import { chatApproval, profileApproval } from '@/model/chat/approvalModes'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const thread = vi.hoisted(() => ({ sessionId: 'live-1' }))
vi.mock('@/model/react', () => ({ useThread: () => thread }))

const forge = { id: 'forge', kind: 'agent', name: 'Forge' } as unknown as Contact
let gateway: GatewayModel
let host: HTMLDivElement
let root: Root

const radio = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((item) => document.getElementById(item.getAttribute('aria-labelledby')!)?.textContent === name)!
const dialog = () => document.querySelector('[role="alertdialog"]')
const click = (target: HTMLElement) => act(async () => target.click())
const inDialog = (name: string) => [...dialog()!.querySelectorAll('button')].find((item) => item.textContent === name)!
const show = (online: boolean) =>
  act(async () =>
    root.render(
      <>
        <ChatApprovalSection gateway={gateway} contact={forge} online={online} />
        <ProfileApprovalSection gateway={gateway} contact={forge} online={online} />
      </>
    )
  )

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  thread.sessionId = 'live-1'
  gateway = { isDemo: true, onlineLink: null } as unknown as GatewayModel
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('starts with asking, and turns it off for one chat only after a yes', async () => {
  await show(true)
  expect(radio('Ask as usual').getAttribute('aria-checked')).toBe('true')
  expect(radio('Always ask').getAttribute('aria-checked')).toBe('true')

  await click(radio('Run without asking'))
  await click(inDialog('Cancel'))
  expect(chatApproval(gateway, forge).value).toBe('off')

  await click(radio('Run without asking'))
  await click(inDialog('Run Without Asking'))
  expect(chatApproval(gateway, forge).value).toBe('on')
  expect(profileApproval(gateway, forge).value).toBe('manual')

  // Back to asking needs no question.
  await click(radio('Ask as usual'))
  expect(dialog()).toBeNull()
  expect(chatApproval(gateway, forge).value).toBe('off')
})

it('asks before a profile lets more through, not when it asks more', async () => {
  await show(true)
  await click(radio('Never ask'))
  expect(profileApproval(gateway, forge).value).toBe('manual')
  await click(inDialog('Never Ask'))
  expect(profileApproval(gateway, forge).value).toBe('off')
  expect(host.textContent).toContain('this chat doesn’t ask either way')

  await click(radio('Smart'))
  expect(dialog()).toBeNull()
  expect(profileApproval(gateway, forge).value).toBe('smart')
})

it('can’t be changed offline', async () => {
  await show(false)
  expect([...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].every((item) => item.disabled)).toBe(true)
  await click(radio('Never ask'))
  expect(dialog()).toBeNull()
})

it('drops an open question when the chat moves to another session', async () => {
  await show(true)
  await click(radio('Run without asking'))
  expect(dialog()).not.toBeNull()
  thread.sessionId = 'live-2'
  await show(true)
  expect(dialog()).toBeNull()
  expect(chatApproval(gateway, forge).value).toBe('off')
})
