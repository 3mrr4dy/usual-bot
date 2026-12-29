/** Settings' search in the demo: where each result leads, and the way back. Which results show when: tests/settings/settingsIndex.test.ts. */
import { expect, test, type Page } from '@playwright/test'

const search = (page: Page) => page.getByRole('searchbox', { name: 'Search settings' })

test('goes to the test notification from Arabic words', async ({ page }) => {
  await page.goto('/settings/general')
  await search(page).fill('اختبار الإشعارات')
  await page.getByRole('button', { name: /^Send a test notification/ }).click()
  await expect(page).toHaveURL(/\/settings\/notifications$/)
  await expect(page.getByRole('heading', { name: 'This browser', exact: true })).toBeFocused()
})

test('opens Activity, and Back returns to Settings', async ({ page }) => {
  await page.goto('/settings/general')
  await search(page).fill('النشاط')
  await page.getByRole('button', { name: /^Activity/ }).click()
  await expect(page).toHaveURL(/\/g\/[^/]+\/activity$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/settings\/general$/)
})

test('leaves out draft sync, which the demo has no switch for', async ({ page }) => {
  await page.goto('/settings/general')
  await search(page).fill('drafts')
  await expect(page.getByText('No settings match “drafts”.')).toBeVisible()
})
