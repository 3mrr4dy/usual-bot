/** Draft sync needs a signed-in gateway, so the demo never offers it or calls its route. Two browsers sharing drafts: tests/sessions/draftSync.test.tsx. */
import { expect, test } from '@playwright/test'

test('the demo offers no draft sync and asks the server for none', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => request.url().includes('/session-drafts') && calls.push(request.url()))
  await page.goto('/g/demo-work/sessions')
  await expect(page.getByRole('button', { name: 'Apps', exact: true })).toBeVisible()
  await page.goto('/settings/general')
  await expect(page.getByRole('switch', { name: 'Show replies instantly' })).toBeVisible()
  await expect(page.getByText('Sync unsent session drafts')).toHaveCount(0)
  expect(calls).toEqual([])
})
