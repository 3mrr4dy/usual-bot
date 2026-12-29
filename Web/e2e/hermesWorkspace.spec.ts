import { expect, test, type Page } from '@playwright/test'

const start = async (page: Page) => {
  await page.goto('/g/demo-work/sessions')
  await page.getByRole('complementary', { name: 'Sessions' }).getByRole('button', { name: 'New session', exact: true }).click()
  const draft = page.getByRole('main').getByRole('textbox', { name: 'Write a message' })
  await draft.fill('مسودة لم تُرسل')
  return draft
}

test('opens Connections over a session and keeps the original composer, sidebar size and route', async ({ page }) => {
  const draft = await start(page)
  const url = page.url()
  const edge = page.getByRole('separator', { name: 'Sessions sidebar width' })
  const width = Number(await edge.getAttribute('aria-valuenow'))
  await edge.press('ArrowRight')
  await expect(edge).toHaveAttribute('aria-valuenow', String(width + 20))
  await page.getByRole('button', { name: 'Collapse Sidebar' }).click()
  await page.getByRole('button', { name: 'Expand Sidebar' }).click()
  await expect(edge).toHaveAttribute('aria-valuenow', String(width + 20))
  await page.getByRole('button', { name: 'Apps', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Connections/ }).click()
  await expect(page.getByRole('tab', { name: 'Connections' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Accounts', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect Gmail', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close Settings' }).click()
  await expect(page).toHaveURL(url)
  await expect(draft).toHaveValue('مسودة لم تُرسل')
})

test('the compact menu opens Manage without a long scroll and keeps destructive actions nested', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 630 })
  await page.goto('/g/demo-work/c/ops')
  await page.getByRole('navigation', { name: 'Chat list' }).getByRole('button', { name: /^Ops,/ }).click({ button: 'right' })
  const menu = page.getByRole('menu').first()
  await expect(menu.getByText('Manage Bot')).toBeVisible()
  expect(await menu.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await expect(menu.getByText(/Delete Bot/)).toHaveCount(0)
  await menu.getByText('Manage Bot').hover()
  await expect(page.getByRole('menuitem', { name: /Delete Bot/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem', { name: /Delete Bot/ })).toBeHidden()
  await expect(menu.getByText('Manage Bot')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})

test('changes only the selected demo Bot after confirmation and supports Arabic settings search', async ({ page }) => {
  await page.goto('/settings/general')
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('إضافات')
  await page.getByRole('button', { name: /Hermes plugins/i }).click()
  const notes = page.getByRole('switch', { name: 'Project notes' })
  await expect(notes).toHaveAttribute('aria-checked', 'false')
  await notes.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(notes).toHaveAttribute('aria-checked', 'false')
  await notes.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Turn On' }).click()
  await expect(notes).toHaveAttribute('aria-checked', 'true')
  const bot = page.getByRole('combobox', { name: 'Bot', exact: true })
  await bot.click()
  await page.getByRole('option', { name: 'Ledger' }).click()
  await expect(notes).toHaveAttribute('aria-checked', 'false')
})

test('saves independent motion, streaming and reading width choices across reload', async ({ page }) => {
  await page.goto('/settings/general')
  const names = ['Reduce motion', 'Show replies instantly', 'Wider reading column']
  for (const name of names) await page.getByRole('switch', { name, exact: true }).click()
  await page.reload()
  for (const name of names) await expect(page.getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('switch', { name: 'Show Bot replies as they’re written' })).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('html')).toHaveAttribute('data-wide-sessions', '')
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', '')
})

test('on a narrow phone Connections and Plugins have no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  for (const path of ['connections?view=accounts', 'bots?section=skills', 'plugins']) {
    await page.goto('/settings/' + path)
    await expect(page.getByRole('combobox', { name: 'Bot', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const pageWidth = await page.locator('.settings-page').first().evaluate(el => el.scrollWidth - el.clientWidth)
    expect(pageWidth).toBeLessThanOrEqual(1)
  }
})

test('clearing a connector search keeps the selected Bot and restores the full catalog after reload', async ({ page }) => {
  await page.goto('/settings/connections?view=accounts&bot=atlas&find=Gmail')
  const query = page.getByRole('searchbox', { name: 'Search accounts' })
  await expect(query).toHaveValue('Gmail')
  await query.press('End')
  await query.press('Backspace')
  await expect(query).toHaveValue('Gmai')
  await expect(query).toBeFocused()
  await expect(page).toHaveURL(url => !url.searchParams.has('find') && url.searchParams.get('bot') === 'atlas')
  await page.getByRole('button', { name: 'Clear Search and Filter', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Disconnect GitHub' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Disconnect GitHub' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Slack' })).toBeVisible()
})
