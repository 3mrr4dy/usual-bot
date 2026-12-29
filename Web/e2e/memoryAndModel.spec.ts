import { expect, test, type Page } from '@playwright/test'

const bot = (page: Page) => page.getByRole('combobox', { name: 'Bot', exact: true })
const pickBot = async (page: Page, name: string) => {
  await bot(page).click()
  await page.getByRole('option', { name, exact: true }).click()
  await expect(bot(page)).toContainText(name)
}

test('finds a memory in Arabic, rewords it and deletes it, for that Bot only', async ({ page }) => {
  await page.goto('/settings/memory?bot=ops')
  await page.getByRole('searchbox', { name: 'Search memories' }).fill('الامور المالية')
  await expect(page.getByRole('button', { name: /يفضّل الردود/ })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search memories' }).fill('')

  await page.getByRole('button', { name: /^db-1 is the primary/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Its notes' })
  const text = sheet.getByRole('textbox', { name: 'Memory' })
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  await text.fill('db-2 is the primary database.')
  // Leaving asks first, and Cancel keeps what's written.
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('alertdialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(text).toHaveValue('db-2 is the primary database.')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toBeHidden()

  await page.getByRole('button', { name: 'db-2 is the primary database.' }).click()
  await sheet.getByRole('button', { name: 'Delete…' }).click()
  await page.getByRole('alertdialog', { name: 'Delete this memory?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('button', { name: 'db-2 is the primary database.' })).toHaveCount(0)

  await pickBot(page, 'Ledger')
  await expect(page.getByRole('button', { name: /^Invoices are numbered/ })).toBeVisible()
})

test('a change waiting for you is saved only when you say so', async ({ page }) => {
  await page.goto('/settings/bots?bot=ledger')
  await page.getByRole('button', { name: /^Memory\s*1 waiting$/ }).click()
  await expect(page).toHaveURL(/\/settings\/memory\?bot=ledger$/)
  const waiting = page.getByRole('region', { name: 'Waiting for your OK' })
  await expect(waiting).toContainText('due within 14 days')
  await waiting.getByRole('button', { name: 'Let Ledger Save It' }).click()
  await expect(waiting).toBeHidden()
  await expect(page.getByRole('button', { name: /^Supplier invoices are due/ })).toBeVisible()
})

test('says a Bot can’t reply, and names who gets its chats before another provider is used', async ({ page }) => {
  await page.goto('/settings/bots?bot=ledger')
  await page.getByRole('button', { name: /^Model\s*Can’t reply now$/ }).click()
  const trouble = page.getByRole('region', { name: 'Can’t reply now' })
  await expect(trouble).toContainText('sign-in has ended')
  await expect(trouble).toContainText('won’t send its chats anywhere else')

  await trouble.getByRole('button', { name: 'Choose Another Model…' }).click()
  const picker = page.getByRole('dialog', { name: 'Choose a Model' })
  const use = picker.getByRole('button', { name: 'Use for New Chats' })
  await expect(use).toBeDisabled()
  await picker.getByRole('radio').first().click()
  await expect(picker.getByText('will get what Ledger’s new chats send')).toHaveCount(0)
  await picker.getByRole('searchbox', { name: 'Search models' }).fill('OpenRouter')
  await picker.getByRole('radio').first().click()
  await expect(picker.getByText('OpenRouter will get what Ledger’s new chats send')).toBeVisible()
  // Nothing has changed until this press.
  await use.click()
  await expect(picker).toBeHidden()
  await expect(trouble).toBeHidden()
  await expect(page.getByRole('region', { name: 'New chats start on' })).toContainText('OpenRouter')

  await pickBot(page, 'Atlas')
  await expect(page.getByRole('region', { name: 'New chats start on' })).toContainText('Anthropic')
  const backups = page.getByRole('region', { name: 'Backups' })
  await backups.getByRole('button', { name: /^Remove / }).click()
  await expect(backups).toContainText('None')
})

test.describe('narrow phone in dark', () => {
  test.use({ viewport: { width: 320, height: 700 }, colorScheme: 'dark' })

  for (const path of ['memory?bot=ledger', 'bots?bot=ledger&section=model']) {
    test(`fits ${path}`, async ({ page }) => {
      await page.goto('/settings/' + path)
      await expect(page.locator('html')).toHaveClass(/dark/)
      await expect(page.getByRole('region', { name: path.startsWith('memory') ? 'Waiting for your OK' : 'Can’t reply now' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect(await page.locator('.settings-page').first().evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    })
  }
})
