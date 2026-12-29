import { expect, test, type Page } from '@playwright/test'

const bot = (page: Page) => page.getByRole('combobox', { name: 'Bot', exact: true })

const pickBot = async (page: Page, name: string) => {
  await bot(page).click()
  await page.getByRole('option', { name, exact: true }).click()
  await expect(bot(page)).toContainText(name)
}

const expectNoSidewaysScroll = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const extra = await page.locator('.settings-page').first().evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(extra).toBeLessThanOrEqual(1)
}

test.describe('wide page', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('goes from a Bot’s overview to its skills, plugins, accounts and profile, always about the same Bot', async ({ page }) => {
    await page.goto('/settings/bots')
    await pickBot(page, 'Ledger')
    await expect(page.getByRole('region', { name: 'What Ledger can use' })).toBeVisible()

    for (const [row, path] of [
      [/^Skills\s*3 of 4 on$/, 'skills'],
      [/^Plugins\s*2 of 3 on$/, 'plugins'],
      [/^Accounts\s*2 connected$/, 'connections']
    ] as const) {
      await page.getByRole('button', { name: row }).click()
      await expect(page).toHaveURL((url) => url.pathname === `/settings/${path}` && url.searchParams.get('bot') === 'ledger')
      await expect(bot(page)).toContainText('Ledger')
      // The sidebar's own tab keeps the Bot too.
      await page.getByRole('tab', { name: 'Bots', exact: true }).click()
      await expect(page.getByRole('tab', { name: 'Bots', exact: true })).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('region', { name: 'What Ledger can use' })).toBeVisible()
    }

    await page.getByRole('button', { name: 'Instructions', exact: true }).click()
    await expect(page).toHaveURL(/\/g\/demo-work\/c\/ledger\/profile\/instructions$/)
  })

  for (const way of ['mouse', 'keyboard'] as const) {
    test(`goes back to Bots by ${way} before the page it left for has been drawn`, async ({ page }) => {
      await page.goto('/settings/bots')
      await pickBot(page, 'Ledger')
      const bots = page.getByRole('tab', { name: 'Bots', exact: true })
      const plugins = page.getByRole('button', { name: /^Plugins\s*2 of 3 on$/ })
      await expect(plugins).toBeVisible()
      // Both in one task, so the router can't draw Plugins in between: the address has moved, the tab hasn't.
      const between = await plugins.evaluate(
        (row: HTMLElement, by) => {
          const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((item) => item.textContent === 'Bots')!
          row.click()
          const seen = { path: location.pathname, selected: tab.getAttribute('aria-selected') }
          if (by === 'mouse') tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
          else tab.focus()
          return seen
        },
        way
      )
      expect(between).toEqual({ path: '/settings/plugins', selected: 'true' })
      await expect(page).toHaveURL(/\/settings\/bots$/)
      await expect(bots).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('region', { name: 'What Ledger can use' })).toBeVisible()
    })
  }

  test('asks before turning a skill off, and changes it for that Bot only', async ({ page }) => {
    await page.goto('/settings/skills?bot=ledger')
    const notes = page.getByRole('switch', { name: 'release-notes', exact: true })
    const question = page.getByRole('alertdialog', { name: 'Turn Off release-notes?' })
    await expect(notes).toBeChecked()

    await notes.click()
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(question).toBeHidden()
    await expect(notes).toBeChecked()

    await notes.click()
    await question.getByRole('button', { name: 'Turn Off' }).click()
    await expect(notes).not.toBeChecked()
    await expect(page.getByRole('region', { name: '2 of 4 on' })).toBeVisible()

    await pickBot(page, 'Atlas')
    await expect(notes).toBeChecked()

    // Turning one on needs no question.
    await pickBot(page, 'Ledger')
    await notes.click()
    await expect(notes).toBeChecked()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  test('filters and searches the skills a Bot has, and opens one to read it', async ({ page }) => {
    await page.goto('/settings/skills?bot=ledger')
    const skills = page.getByRole('region', { name: '3 of 4 on' }).getByRole('switch')
    await expect(skills).toHaveCount(4)

    await page.getByRole('combobox', { name: 'Show', exact: true }).click()
    await page.getByRole('option', { name: 'Off', exact: true }).click()
    await expect(skills).toHaveCount(1)
    await expect(page.getByRole('switch', { name: 'linkedin-post', exact: true })).not.toBeChecked()

    await page.getByRole('searchbox', { name: 'Search skills' }).fill('postgres')
    await expect(page.getByText('No skills match “postgres”.')).toBeVisible()
    await page.getByRole('button', { name: 'Clear Search and Filter' }).click()
    await expect(skills).toHaveCount(4)

    await page.getByRole('button', { name: /^postgres-migrations/ }).click()
    const sheet = page.getByRole('dialog', { name: 'postgres-migrations' })
    await expect(sheet.getByText('Installed from the skills hub')).toBeVisible()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await expect(sheet).toBeHidden()
  })

  test('finds Skills and a hub skill in Arabic, and shows the request before anything is sent', async ({ page }) => {
    await page.goto('/settings/bots?bot=ledger')
    const settingsSearch = page.getByRole('searchbox', { name: 'Search settings' })
    await settingsSearch.fill('مهارات')
    await page.getByRole('button', { name: /^Skills/ }).first().click()
    await expect(page).toHaveURL(/\/settings\/skills/)
    await settingsSearch.fill('')
    await expect(page.getByRole('tab', { name: 'Skills', exact: true })).toHaveAttribute('aria-selected', 'true')

    await pickBot(page, 'Ledger')
    await page.getByRole('button', { name: 'Find more', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Add meeting-notes' })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search the skills hub' }).fill('النصوص')
    await expect(page.getByRole('button', { name: 'Add meeting-notes' })).toBeHidden()
    await expect(page.getByText('مراجعة النصوص العربية وتحسين صياغتها')).toHaveCSS('direction', 'rtl')

    await page.getByRole('button', { name: 'Add arabic-editor' }).click()
    const ask = page.getByRole('dialog', { name: 'Ask Hermes' })
    await expect(ask.getByRole('textbox')).toHaveValue(/“arabic-editor” \(demo\/arabic-editor\).*Ledger \(profile “ledger”\)/)
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(ask).toBeHidden()
    await expect(page).toHaveURL(/\/settings\/skills/)
    await expect(page.getByRole('button', { name: 'Add arabic-editor' })).toBeVisible()
  })
})

test.describe('narrow phone in dark', () => {
  test.use({ viewport: { width: 320, height: 700 }, colorScheme: 'dark' })

  test('opens Skills from the list, fits both parts, and goes back to the list', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByRole('button', { name: 'Skills', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Skills', exact: true, level: 2 })).toBeVisible()
    await pickBot(page, 'Ledger')
    await expect(page.getByRole('switch', { name: 'web-research', exact: true })).toBeVisible()
    await expectNoSidewaysScroll(page)

    await page.getByRole('switch', { name: 'web-research', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('switch', { name: 'web-research', exact: true })).toBeChecked()

    await page.getByRole('button', { name: 'Find more', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Add arabic-editor' })).toBeVisible()
    await expectNoSidewaysScroll(page)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.getByRole('button', { name: 'Skills', exact: true })).toBeVisible()
  })

  test('fits the overview and keeps its Bot on the way to Skills', async ({ page }) => {
    await page.goto('/settings/bots?bot=ledger')
    const row = page.getByRole('button', { name: /^Skills\s*3 of 4 on$/ })
    await expect(row).toBeVisible()
    await expectNoSidewaysScroll(page)
    await row.click()
    await expect(page).toHaveURL(/\/settings\/skills\?bot=ledger$/)
    await expect(bot(page)).toContainText('Ledger')
  })
})
