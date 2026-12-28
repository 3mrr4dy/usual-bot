// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SheetForm } from '@/features/profile/SheetForm'

let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

const back = vi.fn()
const show = (busy: string | null) =>
  act(() =>
    root.render(
      <SheetForm title="Rename" back={{ label: 'Back', perform: back }} busy={busy} action={{ title: 'Save', perform: () => {} }}>
        <input aria-label="Name" />
      </SheetForm>
    )
  )

it('keeps focus in the sheet while it works, and gives it back after', () => {
  show(null)
  const field = document.querySelector('input')!
  field.focus()
  show('Saving…')
  expect(document.activeElement).toBe(document.querySelector('form'))
  expect(document.querySelector('[role=status]')?.textContent).toBe('Saving…')
  show(null)
  expect(document.activeElement).toBe(field)
})

it('ignores Esc while it works, and goes back once it’s done', () => {
  const escape = () => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  show('Saving…')
  escape()
  expect(back).not.toHaveBeenCalled()
  show(null)
  escape()
  expect(back).toHaveBeenCalledOnce()
})

it('gives focus back to the button whose menu opened it', async () => {
  const page = document.body.appendChild(document.createElement('div'))
  page.innerHTML = '<button id="edit">Edit</button><div role="menu" aria-labelledby="edit"><button role="menuitem">Rename…</button></div>'
  page.querySelector<HTMLElement>('[role=menuitem]')!.focus()
  show(null)
  page.querySelector('[role=menu]')!.remove()
  act(() => root.render(null))
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('edit'))
})
