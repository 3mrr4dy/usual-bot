import { expect, test } from '@playwright/test'

for (const width of [390, 1280]) {
  test(`mixed messages keep their text and line directions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 })
    await page.goto('/g/demo-work/c/tutor')
    const main = page.getByRole('main', { name: 'Tutor' })
    const box = main.getByRole('textbox', { name: 'Message Tutor' })
    const first = 'API الجديد شغال على الموقع؟'
    const draft = first + '\nPlease check the logs.\n\n@coder راجع الملف'
    await box.fill(first)
    await expect(box).toHaveCSS('direction', 'rtl')
    await box.fill(draft)
    await expect(box).toHaveAttribute('dir', 'auto')
    await main.getByRole('button', { name: 'Send', exact: true }).click()

    const line = main.getByText(first, { exact: true })
    await expect(line).toHaveCSS('direction', 'rtl')
    await expect(main.getByText('Please check the logs.', { exact: true })).toHaveCSS('direction', 'ltr')
    await expect(main.getByText('@coder راجع الملف', { exact: true })).toHaveCSS('direction', 'rtl')
    expect(await line.evaluate((node) => node.parentElement?.innerText)).toBe(draft)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const next = main.getByRole('textbox')
    await next.fill('Back to English')
    await expect(next).toHaveCSS('direction', 'ltr')
  })
}
