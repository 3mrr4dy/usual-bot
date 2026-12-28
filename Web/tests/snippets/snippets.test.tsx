// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { matchingSnippets, SnippetLibrary, snippetsKey, snippetsOf, type Snippet } from '@/features/snippets/snippetLibrary'
import { Snippets } from '@/features/snippets/Snippets'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import type { OfflineCache } from '@/model/offline/OfflineCache'

const gatewayOf = (id: string, isDemo = false) => ({ id, isDemo }) as GatewayModel
const wipe = (id: string) => GatewayStore.wipe(id, { delete: async () => undefined } as unknown as OfflineCache)

beforeEach(async () => {
  await wipe('one')
  await wipe('two')
  window.localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('the library', () => {
  it('keeps each gateway’s prompts apart, and forgets them on signing out', async () => {
    const one = snippetsOf(gatewayOf('one'))
    one.save(null, '', '  راجع الكود\n')
    snippetsOf(gatewayOf('two')).save(null, 'Two', 'text')
    expect(new SnippetLibrary('one').items.map((item) => item.text)).toEqual(['  راجع الكود\n'])
    await wipe('one')
    expect(one.items).toEqual([])
    expect(local.get(snippetsKey('one'))).toBeNull()
    expect(snippetsOf(gatewayOf('two')).items).toHaveLength(1)
  })

  it('keeps what another tab saved when this one changes something', () => {
    const here = new SnippetLibrary('one')
    const there = new SnippetLibrary('one')
    there.save(null, 'There', 'a')
    here.save(null, 'Here', 'b')
    expect(new SnippetLibrary('one').items.map((item) => item.title)).toEqual(['Here', 'There'])
  })

  it('shows another tab’s change', () => {
    const here = snippetsOf(gatewayOf('one'))
    new SnippetLibrary('one').save(null, 'There', 'a')
    window.dispatchEvent(new StorageEvent('storage', { key: 'usualbot.snippets.one' }))
    expect(here.items.map((item) => item.title)).toEqual(['There'])
  })

  it('says when the browser couldn’t keep a prompt', () => {
    const library = new SnippetLibrary('one')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(library.save(null, '', 'text')).toBeNull()
    expect(library.items).toEqual([])
  })

  it('leaves out entries it can’t read', () => {
    local.setJSON(snippetsKey('one'), [null, { id: 'x' }, { id: 'a', title: '', text: 'ok', usedAt: 1 }])
    expect(new SnippetLibrary('one').items.map((item) => item.id)).toEqual(['a'])
  })

  it('saves nothing for the demo', () => {
    snippetsOf(gatewayOf('demo', true)).save(null, '', 'text')
    expect(local.get(snippetsKey('demo'))).toBeNull()
  })
})

describe('searching', () => {
  const made = (id: string, title: string, text: string): Snippet => ({ id, title, text, usedAt: 0 })
  it.each([
    ['without hamza or marks', 'اكتب إِجابة', 'اجابه'],
    ['a final ya', 'اذهب إلى المستشفى', 'المستشفي'],
    ['a stretched word', 'مرحبـــا', 'مرحبا'],
    ['Arabic digits', 'لخص في ٥ نقاط', '5 نقاط'],
    ['words in any order', 'Review this Pull Request', 'request review']
  ])('%s', (_, text, query) => {
    expect(matchingSnippets([made('a', '', text), made('b', '', 'other')], query).map((item) => item.id)).toEqual(['a'])
  })

  it('puts a match in the title first', () => {
    expect(matchingSnippets([made('a', 'Other', 'review'), made('b', 'Review', 'x')], 'review').map((item) => item.id)).toEqual(['b', 'a'])
  })
})

describe('the dialog', () => {
  let root: Root
  let host: HTMLElement
  let open: boolean
  const insert = vi.fn()
  const show = (draft = '') =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <Snippets open={open} onOpenChange={(next) => { open = next; void show(draft) }} gateway={gatewayOf('one')} insert={insert} draft={draft} />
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
  const option = (words: string) => [...document.querySelectorAll<HTMLElement>('[role=option]')].find((item) => item.textContent?.includes(words))!
  const type = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field) as object, 'value')!.set!.call(field, value)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
  }
  const textarea = () => document.querySelector('textarea')

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = () => undefined
    insert.mockClear()
    open = true
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('finds a prompt and inserts it exactly, once closed', async () => {
    const library = snippetsOf(gatewayOf('one'))
    library.save(null, 'مراجعة', '  راجع هذا\n')
    library.save(null, 'Other', 'other')
    await show()
    const search = document.querySelector('input')!
    await type(search, 'مراجعه')
    expect(search.dir).toBe('rtl')
    search.focus()
    await press('Enter')
    expect(open).toBe(false)
    expect(insert.mock.calls).toEqual([['  راجع هذا\n']])
    expect(library.items[0].title).toBe('مراجعة')
  })

  it('saves the current message as a prompt', async () => {
    await show('لخص هذا الملف')
    await click(option('Save Current Message'))
    expect(textarea()!.value).toBe('لخص هذا الملف')
    expect(textarea()!.dir).toBe('rtl')
    textarea()!.focus()
    await press('Enter', { ctrlKey: true })
    expect(snippetsOf(gatewayOf('one')).items.map((item) => item.text)).toEqual(['لخص هذا الملف'])
    expect(option('لخص هذا الملف')).toBeTruthy()
    expect(insert).not.toHaveBeenCalled()
  })

  it('asks before Escape drops changes, then goes back to the list', async () => {
    const library = snippetsOf(gatewayOf('one'))
    library.save(null, 'Name', 'before')
    await show()
    await click(button('Edit Name'))
    await type(textarea()!, 'after')
    await press('Escape')
    expect(document.querySelector('[role=alertdialog]')).toBeTruthy()
    await click(button('Discard'))
    expect(textarea()).toBeNull()
    expect(open).toBe(true)
    expect(library.items[0].text).toBe('before')
  })

  it('deletes only after you confirm', async () => {
    const library = snippetsOf(gatewayOf('one'))
    library.save(null, 'Name', 'text')
    await show()
    await click(button('Edit Name'))
    await click(button('Delete…'))
    expect(library.items).toHaveLength(1)
    await click(button('Delete'))
    expect(library.items).toHaveLength(0)
    expect(textarea()).toBeNull()
  })

  it('edits the highlighted prompt from an Arabic keyboard', async () => {
    snippetsOf(gatewayOf('one')).save(null, 'Name', 'text')
    await show()
    document.querySelector('input')!.focus()
    await press('ث', { code: 'KeyE', ctrlKey: true })
    expect(textarea()?.value).toBe('text')
  })
})
