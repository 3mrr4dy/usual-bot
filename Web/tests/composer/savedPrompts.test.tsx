// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { MessageBox } from '@/features/composer/MessageBox'
import { complete, menuFor, returnPicks, withoutSavedPromptsCommand } from '@/features/composer/slash'
import { combosOf, shortcuts } from '@/features/shell/keyboard'
import { useShortcutListener } from '@/features/shell/useShortcuts'
import { snippetsOf } from '@/features/snippets/snippetLibrary'
import type { SlashCommand } from '@/model/chat/slashCommand'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const gateway = { id: 'one', isDemo: true } as GatewayModel
vi.mock('@/model/react', async (original) => ({ ...(await original<object>()), useGateway: () => gateway }))
vi.mock('@/features/voice/DictationButton', () => ({ DictationButton: () => null }))

const command = (name: string, description = ''): SlashCommand => ({ name, description, kind: 'command' })
const menu = (text: string, commands: SlashCommand[] | null = []) => menuFor(text, { commands, mentions: [], dismissedText: null, savedPrompts: true })
const names = (text: string, commands?: SlashCommand[] | null) => menu(text, commands).map((item) => (item.kind === 'command' ? item.command.name : ''))

describe('the command', () => {
  it('is offered after the Bot’s own, and still once typed in full', () => {
    expect(names('/', [command('/retry')])).toEqual(['/retry', '/prompts'])
    expect(names('/prompts', null)).toEqual(['/prompts'])
    expect(names('/ret', [command('/retry')])).toEqual(['/retry'])
  })

  it('leaves a name the Bot has to the Bot, and takes the other', () => {
    const own = [command('/Prompts')]
    expect(names('/', own)).toEqual(['/Prompts', '/saved-prompts'])
    expect(withoutSavedPromptsCommand('/prompts', own)).toBeNull()
    expect(withoutSavedPromptsCommand('/saved-prompts', own)).toBe('')
    expect(names('/', [...own, command('/saved-prompts')])).toEqual(['/Prompts', '/saved-prompts'])
    expect(menu('/', [...own, command('/saved-prompts')]).some((item) => item.kind === 'command' && item.local)).toBe(false)
  })

  it('doesn’t take Return from a shorter command typed in full', () => {
    const [first] = menu('/p', [command('/p')])
    expect(first).toMatchObject({ command: { name: '/p' }, local: false })
    expect(returnPicks('/p', first)).toBe(false)
  })

  it('leaves the rest of the draft', () => {
    expect(complete('First line\nthen /pro', menu('then /pro')[0])).toBe('First line\nthen ')
    expect(withoutSavedPromptsCommand('/prompts keep\nthis', null)).toBe('keep\nthis')
    expect(withoutSavedPromptsCommand('about /prompts', null)).toBeNull()
    expect(withoutSavedPromptsCommand('/promptsx', null)).toBeNull()
  })

  it.each([true, false])('has keys no other shortcut has (Apple keyboard: %s)', (apple) => {
    const keys = (id: keyof typeof shortcuts) => combosOf(shortcuts[id], apple).map((combo) => JSON.stringify([combo.key, !!combo.meta, !!combo.ctrl, !!combo.alt, !!combo.shift]))
    const others = (Object.keys(shortcuts) as (keyof typeof shortcuts)[]).filter((id) => id !== 'savedPrompts').flatMap(keys)
    expect(keys('savedPrompts')).toHaveLength(1)
    expect(others).not.toContain(keys('savedPrompts')[0])
  })
})

describe('the message box', () => {
  let root: Root
  let host: HTMLElement
  let text: string
  const send = vi.fn()

  function Box({ start, commands }: { start: string; commands: SlashCommand[] }) {
    useShortcutListener()
    const [draft, setDraft] = useState(start)
    text = draft
    return (
      <MessageBox
        conversation="chat" gatewayId="one" text={draft} onText={setDraft} placeholder="Message" isRunning={false} canSend cantSend={null}
        stopLabel="Stop" accent={null} quotes={[]} onQuotes={() => undefined} transcriptionContactId={null} commands={{ list: commands, load: () => undefined }}
        send={send} stop={() => undefined} focusRequests={0} phone={false}
      />
    )
  }
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  const show = async (start: string, commands: SlashCommand[] = []) => {
    await act(async () => root.render(<TooltipProvider><Box start={start} commands={commands} /></TooltipProvider>))
    await settle()
  }
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
    await settle()
  }
  const shortcut = (init: KeyboardEventInit = {}) => {
    const { key, meta, ctrl, alt } = combosOf(shortcuts.savedPrompts)[0]
    return press(key, { code: 'KeyP', metaKey: meta, ctrlKey: ctrl, altKey: alt, ...init })
  }
  const isOpen = () => document.querySelector('[role=dialog]') !== null

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    Element.prototype.scrollIntoView = () => undefined
    send.mockClear()
    const library = snippetsOf(gateway)
    for (const { id } of [...library.items]) library.remove(id)
    library.save(null, 'Review', 'Review this')
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('opens from the menu, and Return still held neither chooses nor sends', async () => {
    await show('Hello /prompts')
    await press('Enter')
    expect(isOpen()).toBe(true)
    await press('Enter', { repeat: true })
    expect(isOpen()).toBe(true)
    expect(text).toBe('Hello ')
    await press('Enter')
    expect(isOpen()).toBe(false)
    expect(text).toBe('Hello Review this')
    expect(send).not.toHaveBeenCalled()
  })

  it('opens rather than sends with the menu closed, keeping what follows', async () => {
    await show('/prompts and this')
    await press('Enter')
    expect(isOpen()).toBe(true)
    expect(text).toBe('and this')
    expect(send).not.toHaveBeenCalled()
  })

  it('sends the Bot’s own command of that name', async () => {
    await show('/prompts', [command('/prompts')])
    await press('Enter')
    expect(isOpen()).toBe(false)
    expect(send).toHaveBeenCalledWith('/prompts')
  })

  it('opens from the keys with the draft untouched, but not while composing', async () => {
    await show('My draft')
    await shortcut({ isComposing: true })
    await shortcut({ keyCode: 229 })
    expect(isOpen()).toBe(false)
    await shortcut()
    expect(isOpen()).toBe(true)
    await press('Escape')
    expect(isOpen()).toBe(false)
    expect(text).toBe('My draft')
    expect(send).not.toHaveBeenCalled()
  })
})
