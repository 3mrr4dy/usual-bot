/** Menus, forms and questions share keyboard focus with the chat, in the demo only. */
import { expect, test } from '@playwright/test'

test('closing Export returns to Share and leaves the draft and question intact', async ({ page }) => {
  await page.goto('/g/demo-work/c/scribe')
  const chat = page.getByRole('main', { name: 'Scribe' })
  const box = chat.getByRole('textbox', { name: 'Answer Scribe' })
  const share = chat.getByRole('button', { name: 'Share', exact: true })
  await box.fill('مسودة عن example.com')
  await share.click()
  await page.getByRole('menuitem', { name: /Export Chat/ }).click()
  const form = page.getByRole('dialog', { name: 'Export Chat' })
  await expect(form.getByRole('radio', { name: 'Markdown' })).toBeChecked()
  await expect(form.getByRole('switch', { name: 'Hide secrets' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(share).toBeFocused()
  await expect(box).toHaveValue('مسودة عن example.com')

  const question = chat.getByRole('region', { name: 'Scribe has a question' })
  const first = question.getByRole('button', { name: 'Search that keeps up' })
  await first.focus()
  await page.keyboard.press('ArrowDown')
  await expect(question.getByRole('button', { name: 'Find anything in your docs' })).toBeFocused()
  await page.keyboard.press('Home')
  await expect(first).toBeFocused()
  await expect(box).toHaveValue('مسودة عن example.com')
})
