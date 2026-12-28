/**
 * Earlier chats away from the Sessions button, in demo mode: found in the ⌘K palette and read from
 * there, and All Sessions… in the Bot's profile. Atlas has one earlier chat, about Postgres.
 */
import { expect, type Page, test } from '@playwright/test'

const arabicName = 'خطة البحث'

async function openAtlas(page: Page, path = '') {
  await page.goto(`/g/demo-work/c/atlas${path}`)
  await expect(page.getByRole('main', { name: 'Atlas' }).getByRole('article').first()).toBeVisible()
}

async function search(page: Page, query: string) {
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.getByRole('dialog', { name: 'Search', exact: true })
  await palette.getByRole('combobox').fill(query)
  return { palette, earlier: palette.getByRole('group', { name: /^Earlier chats/ }) }
}

const reader = (page: Page) => page.getByRole('dialog').filter({ hasText: 'Read only. Atlas no longer sees this chat.' })

test.use({ viewport: { width: 1280, height: 800 } })

test('the palette finds an earlier chat by its last message and reads it', async ({ page }) => {
  await openAtlas(page)
  const { palette, earlier } = await search(page, 'postgres million')
  const found = earlier.getByRole('option')
  await expect(found).toHaveCount(1)
  await expect(found).toHaveAccessibleName(/earlier chat with Atlas.*opens read-only/)
  await expect(found).toContainText('Atlas')

  await found.click()
  await expect(palette).toBeHidden()
  await expect(reader(page).getByText('When would we outgrow it?')).toBeVisible()
  await reader(page).getByRole('button', { name: 'Done' }).click()
  await expect(reader(page)).toBeHidden()
  await expect(page).toHaveURL(/\/g\/demo-work\/c\/atlas$/)
})

test('the palette opens an earlier chat from the keyboard, and keeps its actions', async ({ page }) => {
  await openAtlas(page)
  const { palette, earlier } = await search(page, 'sett')
  await expect(palette.getByRole('option', { name: /^Settings/ })).toBeVisible()
  await expect(earlier).toHaveCount(0)
  await palette.getByRole('combobox').fill('atlas postgres')
  await expect(earlier.getByRole('option')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(reader(page)).toBeVisible()
})

test('All Sessions… in the profile names a chat, which the palette then finds', async ({ page }) => {
  await openAtlas(page, '/profile')
  await page.getByRole('button', { name: 'All Sessions…' }).click()
  const sessions = page.getByRole('dialog', { name: 'Sessions', exact: true })
  const row = sessions.getByRole('listitem').filter({ hasText: 'Postgres' })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: /^More for / }).click()
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  await sessions.getByRole('textbox', { name: 'Session name' }).fill(arabicName)
  await sessions.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(sessions.getByText(arabicName, { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sessions).toBeHidden()

  const { earlier } = await search(page, 'خطه')
  await expect(earlier.getByText(arabicName, { exact: true })).toHaveAttribute('dir', 'rtl')
  await earlier.getByRole('option').click()
  await expect(page.getByRole('dialog', { name: arabicName }).getByText('Read only. Atlas no longer sees this chat.')).toBeVisible()
})
