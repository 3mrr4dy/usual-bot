import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1200, height: 735 } })

test('finds an early Arabic message in 5000, pages toward newer rows and goes straight back to live', async ({ page }) => {
  test.setTimeout(60_000)
  await page.routeWebSocket(/\?token=/, () => {})
  const history = Array.from({ length: 5000 }, (_, index) => ({
    role: index % 2 ? 'assistant' : 'user',
    text: index === 143 ? 'مَوْعِدُ التَّجْدِيد المبكر' : index === 3120 ? 'مراجعة الخادم البديل' : 'Record ' + index + ' — ملخص العمل',
    timestamp: 1794150000 + index
  }))
  // The demo imports a Vite JSON module per chat. Don't send the fixture through any gateway.
  await page.context().route('**/demo/chats/tutor.json*', route => route.fulfill({
    contentType: 'text/javascript',
    headers: { 'cache-control': 'no-store' },
    body: 'export default ' + JSON.stringify(history)
  }))
  const loaded = page.waitForResponse(response => response.url().includes('/demo/chats/tutor.json'))
  await page.goto('/g/demo-work/c/tutor')
  expect((await loaded).headers()['cache-control']).toBe('no-store')
  const chat = page.getByRole('main', { name: 'Tutor' })
  const log = chat.getByRole('log')
  const latest = log.getByText('Record 4999', { exact: false })
  const mounted = () => log.locator('[data-row-id]').count()
  await expect(latest).toBeAttached({ timeout: 20_000 })
  expect(await mounted()).toBeLessThan(200)
  await page.keyboard.press(process.platform === 'darwin' ? 'Alt+Meta+f' : 'Control+Alt+f')
  const field = chat.getByRole('textbox', { name: 'Find in this chat' })
  const start = Date.now()
  await field.fill('موعد التجديد')
  await expect(log.locator('.found-row')).toContainText('المبكر')
  await expect(log.locator('.found-row')).toBeInViewport()
  console.log('Arabic find including typing debounce (ms), rows mounted', Date.now() - start, await mounted())
  expect(await mounted()).toBeLessThan(200)
  await expect(latest).not.toBeAttached()
  const down = chat.getByRole('button', { name: /^Jump to latest message/ })
  await expect(down).toBeVisible()

  // Approach the lower edge of this page without jumping to the end of the entire transcript.
  const before = await mounted()
  await log.evaluate(element => { element.scrollTop = element.scrollHeight - element.clientHeight - 60 })
  await expect.poll(mounted).toBeGreaterThan(before)
  await expect(latest).not.toBeAttached()
  await field.fill('مراجعة الخادم')
  await expect(log.locator('.found-row')).toContainText('البديل')
  await expect(log.locator('.found-row')).toBeInViewport()
  expect(await mounted()).toBeLessThan(200)
  await down.click()
  await expect(latest).toBeAttached()
  await expect.poll(() => log.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1)
  expect(await mounted()).toBeLessThan(200)
  await expect(down).not.toBeVisible()

  // Sending while away must bring the real tail back, even before the answer starts.
  await field.fill('موعد التجديد')
  await expect(log.locator('.found-row')).toContainText('المبكر')
  await expect(latest).not.toBeAttached()
  await field.press('Escape')
  const composer = chat.getByRole('textbox', { name: 'Message Tutor' })
  await composer.fill('ملخص المراجعة')
  await composer.press('Enter')
  await expect(latest).toBeAttached()
  await expect(log.getByText('ملخص المراجعة', { exact: true })).toBeInViewport()
  expect(await mounted()).toBeLessThan(200)
})
