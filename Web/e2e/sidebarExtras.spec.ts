/**
 * The sidebar's Waiting on you, Snoozed list, Unread filter and a paused Bot, in demo mode.
 */
import { expect, type Page, test } from '@playwright/test'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Chats' })
const row = (page: Page, name: string) => sidebar(page).getByRole('button', { name: new RegExp(`^${name}\\b`) }).first()

test.use({ viewport: { width: 1280, height: 800 } })

test('answers an approval from Waiting on you', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await expect(sidebar(page).getByRole('button', { name: /^Waiting on you/ })).toHaveCount(0)
  await sidebar(page).getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Waiting on you', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Waiting on you' })
  await expect(sheet.getByText('Forge wants to run a command')).toBeVisible()
  // Forge's command comes first; the folder behind it and its ask in Launch crew follow.
  await sheet.getByRole('button', { name: 'Allow once' }).first().click()
  await expect(sheet.getByText('Forge wants to run a command')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet).toHaveCount(0)
})

test('unfolds the Snoozed list, and shows a paused Bot with Resume', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await sidebar(page).getByRole('button', { name: /^Snoozed, / }).click()
  await row(page, 'Tutor').click()
  await expect(page).toHaveURL(/\/c\/tutor$/)
  await expect(page.locator('[data-status=paused]')).toHaveCount(0)
  const paused = page.locator('.chat-header').getByRole('button', { name: 'Tutor is paused' })
  await paused.click()
  const panel = page.getByRole('dialog', { name: /^Tutor is paused/ })
  await expect(panel.getByText(/Its routines are off/)).toBeVisible()
  await panel.getByRole('button', { name: 'Resume Tutor' }).click()
  await expect(panel).toHaveCount(0)
  await expect(paused).toHaveCount(0)
})

test('keeps only unread chats with the Unread filter', async ({ page }) => {
  await page.goto('/g/demo-work/c/ops')
  await sidebar(page).getByRole('button', { name: 'Filter' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Unread Only' }).or(page.getByRole('menuitem', { name: 'Unread Only' })).click()
  // Atlas has an unread reply, Ledger a mark, and Launch crew waits on you; Ops is open, so it stays.
  await expect(row(page, 'Atlas')).toBeVisible()
  await expect(row(page, 'Ledger')).toBeVisible()
  await expect(row(page, 'Launch crew')).toBeVisible()
  await expect(row(page, 'Courier')).toHaveCount(0)
})
