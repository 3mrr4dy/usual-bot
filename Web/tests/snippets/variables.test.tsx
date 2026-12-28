// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { fillPrompt, promptVariables } from '@/features/snippets/promptVariables'
import { snippetsOf } from '@/features/snippets/snippetLibrary'
import { Snippets } from '@/features/snippets/Snippets'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

describe('finding blanks', () => {
  it('names each once, in order', () => {
    expect(promptVariables('{{الموقع}} {{domain}}{{اسم العميل}} {{الموقع}} {{due_date-2}}')).toEqual(['الموقع', 'domain', 'اسم العميل', 'due_date-2'])
  })

  it('takes the same Arabic letter typed two ways as one', () => {
    expect(promptVariables('{{\u0622خر}} {{\u0627\u0653خر}}')).toEqual(['\u0622خر'])
  })

  it.each(['{{ domain }}', '{{user.name}}', '{{#if}}', '{{/if}}', '{{a | upper}}', '{{f()}}', '{{1}}', '{{}}', '{{a\nb}}', '{domain}', '{{{domain}}}', '${{domain}}', '\\{{domain}}', `{{${'a'.repeat(41)}}}`])(
    'leaves %j alone',
    (text) => expect(promptVariables(text)).toEqual([])
  )
})

it('puts values in as typed, without filling blanks inside them', () => {
  const values = new Map([['a', '$& {{b}}'], ['b', 'B']])
  expect(fillPrompt(' {{a}}\n{{b}} {{a}} {{ c }}\n', values)).toBe(' $& {{b}}\nB $& {{b}} {{ c }}\n')
})

describe('inserting a prompt with blanks', () => {
  const gateway = { id: 'variables', isDemo: false } as GatewayModel
  const text = 'افحص {{الموقع}} يوم {{التاريخ}} ثم {{الموقع}}'
  const insert = vi.fn()
  let root: Root
  let host: HTMLElement
  let open: boolean
  const show = () =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <Snippets open={open} onOpenChange={(next) => { open = next; void show() }} gateway={gateway} insert={insert} draft="" />
        </TooltipProvider>
      )
    )
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
    await settle()
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)!
  const click = async (element: HTMLElement) => {
    await act(async () => element.click())
    await settle()
  }
  const field = (name: string) => [...document.querySelectorAll('label')].find((item) => item.textContent === name)!.control as HTMLInputElement
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const choose = async () => {
    await show()
    document.querySelector('input')!.focus()
    await press('Enter')
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = () => undefined
    insert.mockClear()
    snippetsOf(gateway).clear()
    snippetsOf(gateway).save(null, 'فحص', text)
    open = true
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('asks for each once, previews, and inserts from the keyboard', async () => {
    await choose()
    expect(open).toBe(true)
    expect(document.querySelectorAll('form input')).toHaveLength(2)
    expect(document.activeElement).toBe(field('الموقع'))
    expect(field('الموقع').dir).toBe('rtl')
    await type(field('الموقع'), 'example.com')
    await press('Enter', { repeat: true })
    expect(document.activeElement).toBe(field('الموقع'))
    await press('Enter')
    expect(document.activeElement).toBe(field('التاريخ'))
    await press('Enter')
    expect(open).toBe(true)
    expect(button('Insert').disabled).toBe(true)
    await type(field('التاريخ'), 'الأحد')
    const filled = 'افحص example.com يوم الأحد ثم example.com'
    expect(document.querySelector('[role=group][tabindex="0"]')!.textContent).toBe(filled)
    await press('Enter', { isComposing: true })
    expect(insert).not.toHaveBeenCalled()
    await press('Enter')
    expect(open).toBe(false)
    expect(insert.mock.calls).toEqual([[filled]])
    expect(snippetsOf(gateway).items[0].text).toBe(text)
  })

  it('inserts it as written', async () => {
    await choose()
    await click(button('Insert as Written'))
    expect(open).toBe(false)
    expect(insert.mock.calls).toEqual([[text]])
  })

  it('goes back to the list on Escape', async () => {
    await choose()
    await press('Escape')
    expect(open).toBe(true)
    expect(document.querySelector('[role=option]')).toBeTruthy()
    expect(insert).not.toHaveBeenCalled()
  })

  it('names the blanks in the editor', async () => {
    await show()
    await click(button('Edit فحص'))
    const hint = document.getElementById(document.querySelector('textarea')!.getAttribute('aria-describedby')!)!
    expect(hint.textContent).toBe('Asks before inserting: الموقع, التاريخ')
  })
})
