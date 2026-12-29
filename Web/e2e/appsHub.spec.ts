/** Apps, one click from either sidebar: what a Bot has, what it could have, and adding one, in the demo only. */
import { expect, test } from '@playwright/test'

for (const path of ['c/ops', 'sessions']) {
  test(`opens in one click over ${path}, and closes back to it`, async ({ page }) => {
    await page.goto(`/g/demo-work/${path}`)
    await page.getByRole('button', { name: 'Apps', exact: true }).click()
    await expect(page).toHaveURL(/\/settings\/connections$/)
    await expect(page.getByRole('heading', { name: 'Your apps', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Discover', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close Settings' }).click()
    await expect(page).toHaveURL(new RegExp(`/g/demo-work/${path}`))
  })
}

test('finds an app in Arabic, asks no other site for its icon, and opens a catalog app to add', async ({ page, baseURL }) => {
  const elsewhere: string[] = []
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(baseURL!).origin) elsewhere.push(request.url())
  })
  await page.goto('/settings/connections?bot=atlas')
  const search = page.getByRole('searchbox', { name: 'Search apps' })
  await search.fill('جيميل')
  await expect(page.getByRole('button', { name: 'Connect Gmail', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Slack', exact: true })).toHaveCount(0)
  await search.fill('brave')
  await page.getByRole('button', { name: 'Add Brave Search', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'New App' })
  await expect(sheet.getByLabel('Brave Search API key')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  expect(elsewhere).toEqual([])
})
