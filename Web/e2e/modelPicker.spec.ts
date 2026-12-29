/** A chat's model list: services apart from who makes the models, in the demo only. */
import { expect, test } from '@playwright/test'

for (const width of [1200, 390]) {
  test(`finds a model by service, maker and Arabic name at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/g/demo-work/c/ops/profile')
    await page.getByRole('button', { name: 'Bot Settings' }).click()
    await page.getByRole('button', { name: 'Model: Claude Sonnet 5.5' }).click()
    const list = page.getByRole('group', { name: 'Models', exact: true })
    await expect(list.locator('[aria-current]')).toContainText('Claude Sonnet 5.5')
    await list.getByRole('button', { name: /^OpenRouter/ }).click()
    await expect(list.getByRole('group', { name: 'xAI' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Search models' }).fill('ديبسيك')
    await expect(list.getByRole('button')).toHaveCount(1)
    // Not pressed: the demo has no gateway to switch it.
    await expect(list.getByRole('button', { name: 'DeepSeek V4' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
